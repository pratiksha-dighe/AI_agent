// Interactive chat: npm run cli
import { createInterface } from "node:readline/promises";
import { MemorySaver } from "@langchain/langgraph";
import { config } from "./config.js";
import { createRestaurantAgent } from "./restaurantAgent.js";
import { createSession } from "./session.js";

// Keep the chat readable. Set LOG_LEVEL=info to see every model and tool call.
if (!process.env.LOG_LEVEL) config.logLevel = "warn";

// MemorySaver lives in this process, so conversations end when it exits.
const agent = createRestaurantAgent(undefined, {
  checkpointer: new MemorySaver(),
});
let session = createSession(agent);

const input = createInterface({ input: process.stdin, output: process.stdout });
input.setPrompt("\nYou: ");

// Input can end (Ctrl+D, or a pipe) while a reply is still being written.
let closed = false;
input.on("close", () => (closed = true));
console.log("Namaste Eats. Type /new for a new conversation or /exit to quit.");
input.prompt();

let awaitingApproval = false;

function show({ messages, approvals }) {
  awaitingApproval = approvals.length > 0;

  if (awaitingApproval) {
    for (const action of approvals) console.log(`\n${action.description}`);
    console.log("Type yes to approve. Anything else declines.");
    return;
  }

  const tools = messages.filter((m) => m.type === "tool").map((m) => m.name);
  if (tools.length) console.log(`[used: ${tools.join(", ")}]`);
  console.log(`Agent: ${messages.at(-1).text}`);
}

for await (const line of input) {
  const text = line.trim();

  if (text === "/exit") break;

  if (text === "/new") {
    session = createSession(agent);
    awaitingApproval = false;
    console.log("Started a new conversation.");
  } else if (text) {
    try {
      // Only an explicit yes approves a write.
      show(
        awaitingApproval
          ? await session.decide(/^(y|yes)$/i.test(text))
          : await session.ask(text)
      );
    } catch {
      awaitingApproval = false;
      console.log(
        "Agent: Sorry, something went wrong. If you were ordering, ask me to check before trying again."
      );
    }
  }

  if (!closed) input.prompt();
}
input.close();
