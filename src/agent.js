
import ai from "../gemini.js";
import { getMenuTool, getStockTool } from "./tools.js";
import { getMenu } from "./menu.js";
import { getStock } from "./stock.js";

const question =
  process.argv.slice(2).join(" ") ||
  "What is the price and available stock of Paneer Tikka at Namaste Eats?";

const MODEL = "gemini-3.5-flash-lite";
const MAX_ITERATIONS = 10;

const tools = [
  {
    functionDeclarations: [getMenuTool, getStockTool],
  },
];

async function executeTool(functionCall) {
  console.log("\nExecuting tool:", functionCall.name);

  if (functionCall.name === "getMenu") {
    return await getMenu();

  } else if (functionCall.name === "getStock") {
    const itemid = functionCall.args?.itemid;

    if (itemid === undefined || itemid === null) {
      throw new Error("Missing itemid for getStock");
    }

    return await getStock(itemid);

  } else {
    throw new Error(`Unknown tool: ${functionCall.name}`);
  }
}

async function runAgent() {
  // Conversation history
  const contents = [
    {
      role: "user",
      parts: [{ text: question }],
    },
  ];

  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
    console.log(`\n========== AGENT ITERATION ${iteration} ==========`);

    // Step 1: Send conversation to Gemini
    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: {
        systemInstruction: `
          You are a restaurant assistant for Namaste Eats.

          Available tools:
          - getMenu: Fetch the restaurant menu and item IDs.
          - getStock: Fetch stock for a menu item using its item ID.

          Rules:
          - Use tools whenever menu prices or stock information are requested.
          - If you need an item ID, call getMenu first.
          - Use the actual tool results to answer.
          - Never invent prices, item IDs, or stock quantities.
          - If an item is not found, explain that clearly.
        `,
        tools,
      },
    });

    // Step 2: Check whether Gemini requested tools
    const functionCalls = response.functionCalls ?? [];

    // Step 3: No more tools means Gemini has generated its final answer
    if (functionCalls.length === 0) {
      console.log("\n========== FINAL ANSWER ==========");
      console.log(response.text);
      return response.text;
    }

    // Step 4: Save Gemini's function-call message to conversation history
    contents.push(response.candidates[0].content);
    console.log("Gemini requested tools:", functionCalls.map((f) => f.name));
    // Step 5: Execute every requested tool
    for (const functionCall of functionCalls) {
      const result = await executeTool(functionCall);

      console.log("Tool result:", result);

      // Step 6: Send the result back to Gemini
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: functionCall.name,
              response: { result },
            },
          },
        ],
      });
    }
  }

  throw new Error(
    `Agent stopped after reaching ${MAX_ITERATIONS} iterations.`
  );
}

runAgent().catch((error) => {
  console.error("Agent error:", error);
});
