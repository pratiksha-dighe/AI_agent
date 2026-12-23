
import { createAgent } from "langchain";
import { ChatGoogle } from "@langchain/google";
import { menuTool, stockTool } from "./tools.js";
import dotenv from "dotenv";

dotenv.config();

// Initialize Gemini through LangChain
const model = new ChatGoogle({
  model: "gemini-3.5-flash-lite",
  apiKey: process.env.GEMINI_API_KEY,
  temperature: 0,
});

// Create agent
const agent = createAgent({
  model,
  tools: [menuTool, stockTool],

  systemPrompt: `
    You are a helpful AI restaurant assistant for Namaste Eats.

    You can use these tools:

    1. getMenu:
       Retrieves menu items and their prices.

    2. getStock:
       Retrieves current stock and availability.

    RULES:

    - For menu questions, use getMenu.
    - For stock or availability questions, use getStock.
    - If a question requires both menu information and stock,
      use the relevant tools.
    - Reuse retrieved information within the current conversation
      whenever possible.
    - Never invent menu items, prices or stock information.
    - Menu listing does not guarantee item availability.
    - If information is missing, tell the customer.
    - Avoid unnecessary tool calls.
    - Respond in a friendly and conversational manner.
  `,
});

// Read user question from CLI
const question =
  process.argv.slice(2).join(" ") ||
  "What is the price of Paneer Tikka?";

// Invoke agent
const result = await agent.invoke(
  {
    messages: [
      {
        role: "user",
        content: question,
      },
    ],
  },
  {
    recursionLimit: 10,
  }
);

// Display agent execution
for (const message of result.messages) {
  console.log("\n------------------------------");

  if (message.tool_calls?.length) {
    for (const call of message.tool_calls) {
      console.log("Tool requested:", call.name);
      console.log("Arguments:", call.args);
      console.log("Call ID:", call.id);
    }
  } else if (message.type === "tool") {
    console.log("Tool executed:", message.name);
    console.log("Tool result:", message.content);
  } else {
    console.log(message.type, message.content);
  }
}

console.log("\n========== FINAL ANSWER ==========");
console.log(result.messages.at(-1)?.content);
