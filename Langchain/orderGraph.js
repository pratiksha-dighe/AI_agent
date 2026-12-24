// Learning exercise: ordering as a hand-built LangGraph.
//
//   readOrder -> checkStock -> confirm -> placeOrder
//                     |            |
//                  explain      declined
//
// createAgent lets the model choose each next step. Here the code fixes the
// steps and the model does one job: turning a sentence into item ids.
//
// Run it: npm run order -- "two veg pulao and four butter naan"
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import {
  Annotation,
  Command,
  END,
  interrupt,
  MemorySaver,
  START,
  StateGraph,
} from "@langchain/langgraph";
import { z } from "zod";
import { getJson, requestJson } from "./apiClient.js";
import { signToken } from "./auth.js";
import { config } from "./config.js";
import { createModel } from "./restaurantAgent.js";

const orderSchema = z.object({
  items: z
    .array(z.object({ itemId: z.number().int(), quantity: z.number().int() }))
    .describe("Items from the menu that the customer asked for"),
  notOnMenu: z.array(z.string()).describe("Requested things that are not on the menu"),
});

// Structured output: the reply must match the schema, so code can use it.
export function modelExtractor(model = createModel()) {
  const structured = model.withStructuredOutput(orderSchema);
  return (request, menu) =>
    structured.invoke([
      {
        role: "system",
        content: `Extract the order. Use only these menu items: ${JSON.stringify(menu)}`,
      },
      { role: "user", content: request },
    ]);
}

// State is what the nodes share. Each node returns only what it changes, and
// the checkpointer saves it after every step.
const State = Annotation.Root({
  request: Annotation(),
  requestKey: Annotation(), // idempotency key for this order
  lines: Annotation(),
  problems: Annotation(),
  approved: Annotation(),
  outcome: Annotation(),
});

export function createOrderGraph({ extract, checkpointer = new MemorySaver() }) {
  async function readOrder({ request }) {
    const menu = await getJson("/menu");
    const { items, notOnMenu } = orderSchema.parse(await extract(request, menu));

    const quantities = new Map();
    for (const { itemId, quantity } of items) {
      quantities.set(itemId, (quantities.get(itemId) ?? 0) + quantity);
    }
    const problems = notOnMenu.map((name) => `${name} is not on the menu`);
    const lines = [];
    // The schema fixes the shape, not the truth, so check the values too.
    for (const [itemId, quantity] of quantities) {
      const item = menu.find((entry) => entry.id === itemId);
      if (!item) problems.push(`There is no item #${itemId}`);
      else if (quantity < 1 || quantity > 20) {
        problems.push(`Quantity of ${item.name} must be 1 to 20`);
      } else lines.push({ itemId, quantity, name: item.name, price: item.price });
    }
    if (!lines.length && !problems.length) problems.push("I found nothing to order");

    // Reset the rest, in case this thread has handled an order before.
    return { lines, problems, requestKey: randomUUID(), approved: false, outcome: null };
  }

  async function checkStock({ lines, problems }) {
    const short = await Promise.all(
      lines.map(async ({ itemId, quantity, name }) => {
        const { stock } = await getJson(`/stock/${itemId}`);
        return stock < quantity ? `Only ${stock} of ${name} in stock` : null;
      })
    );
    return { problems: [...problems, ...short.filter(Boolean)] };
  }

  const explain = ({ problems }) => ({
    outcome: `I could not place that order. ${problems.join(". ")}.`,
  });

  // interrupt() pauses here. On resume the whole node runs again from the top,
  // so nothing with a side effect may come before it.
  function confirm({ lines }) {
    const total = lines.reduce((sum, l) => sum + l.quantity * l.price, 0);
    const summary = lines.map((l) => `${l.quantity} x ${l.name} at ₹${l.price}`);
    const answer = interrupt(`${summary.join("\n")}\nTotal: ₹${total}`);
    return { approved: answer === true };
  }

  const declined = () => ({ outcome: "Nothing was ordered." });

  async function placeOrder({ lines, requestKey }, runtime) {
    const token = runtime.context?.authToken;
    if (!token) throw new Error("No customer is signed in");
    try {
      const order = await requestJson("/orders", {
        method: "POST",
        body: { items: lines.map(({ itemId, quantity }) => ({ itemId, quantity })) },
        headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": requestKey },
      });
      return { outcome: `Order #${order.id} placed. Total: ₹${order.total}` };
    } catch (error) {
      if (!error.status) throw error; // no answer: let the retry policy handle it
      return { outcome: `The order was refused. ${error.message}` };
    }
  }

  return new StateGraph(State, z.object({ authToken: z.string().optional() }))
    .addNode("readOrder", readOrder)
    .addNode("checkStock", checkStock)
    .addNode("explain", explain)
    .addNode("confirm", confirm)
    .addNode("declined", declined)
    .addNode("placeOrder", placeOrder, {
      // Safe to repeat: every attempt sends the same idempotency key.
      retryPolicy: { maxAttempts: 2, retryOn: (error) => !error.status, logWarning: false },
    })
    .addEdge(START, "readOrder")
    .addEdge("readOrder", "checkStock")
    .addConditionalEdges(
      "checkStock",
      ({ problems }) => (problems.length ? "explain" : "confirm"),
      ["explain", "confirm"]
    )
    .addConditionalEdges(
      "confirm",
      ({ approved }) => (approved ? "placeOrder" : "declined"),
      ["placeOrder", "declined"]
    )
    .addEdge("explain", END)
    .addEdge("declined", END)
    .addEdge("placeOrder", END)
    .compile({ checkpointer });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const request = process.argv.slice(2).join(" ");
  if (!request) throw new Error('Usage: npm run order -- "two veg pulao"');

  const graph = createOrderGraph({ extract: modelExtractor() });
  const options = {
    configurable: { thread_id: randomUUID() },
    context: { authToken: signToken(config.customerId) },
  };

  let sent = false; // whether an order may have reached the API
  try {
    let result = await graph.invoke({ request }, options);
    if (result.__interrupt__) {
      console.log(result.__interrupt__[0].value);
      const input = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await input.question("Type yes to order: ");
      input.close();
      sent = /^(y|yes)$/i.test(answer.trim());
      result = await graph.invoke(
        new Command({ resume: sent }),
        options
      );
    }
    console.log(result.outcome);
  } catch (error) {
    const advice = sent ? "Check your orders before retrying." : "Nothing was ordered.";
    console.log(`Something went wrong: ${error.message}\n${advice}`);
    process.exitCode = 1;
  }
}
