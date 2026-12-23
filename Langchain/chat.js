
import "dotenv/config";

import { ChatGoogle } from "@langchain/google/node";

import {
  SystemMessage,
  HumanMessage,
  ToolMessage,
} from "@langchain/core/messages";

import { getMenuTool, getStockTool } from "./tools.js";

const model = new ChatGoogle({
  model: "gemini-3.5-flash-lite",
  apiKey: process.env.geminiapi_key,
});

const tools = [getMenuTool, getStockTool];

// Make tools available to Gemini
const modelWithTools = model.bindTools(tools);

// Map tool names to actual LangChain tools
const toolsByName = {
  getMenu: getMenuTool,
  getStock: getStockTool,
};

const question =
  process.argv.slice(2).join(" ") ||
  "Check stock for Paneer Tikka and Chicken Biryani.";

const MAX_ITERATIONS = 10;

async function runAgent() {
  // Step 1: Initialize conversation history
  const messages = [
    new SystemMessage(`
      You are a restaurant assistant for Namaste Eats.

      Available tools:
      1. getMenu: Fetch the complete menu.
      2. getStock: Fetch stock using an item ID.

      Rules:
      - Use tools to retrieve menu and stock information.
      - If you need an item ID, call getMenu first.
      - Never invent prices or stock quantities.
      - Answer using actual tool results.
    `),

    new HumanMessage(question),
  ];

  // Step 2: Agent loop
  for (
    let iteration = 1;
    iteration <= MAX_ITERATIONS;
    iteration++
  ) {
    console.log(`\n========== ITERATION ${iteration} ==========`);

    // Step 3: Invoke Gemini through LangChain
    const response = await modelWithTools.invoke(messages);

    // Step 4: Check tool calls
    const functionCalls = response.tool_calls ?? [];

    if (functionCalls.length === 0) {
      console.log("\n========== FINAL ANSWER ==========");
      console.log(response.text || response.content);
      return;
    }

    console.log(
      "Gemini requested tools:",
      functionCalls.map((call) => call.name)
    );

    // Step 5: Add Gemini's response to conversation history
    messages.push(response);

    // Step 6: Execute requested tools
    const toolMessages = await Promise.all(
      functionCalls.map(async (functionCall) => {
        console.log("\nExecuting:", functionCall.name);
        console.log("Arguments:", functionCall.args);

        const selectedTool = toolsByName[functionCall.name];

        if (!selectedTool) {
          throw new Error(
            `Unknown tool: ${functionCall.name}`
          );
        }

        const result = await selectedTool.invoke(
          functionCall.args ?? {}
        );

        console.log("Tool result:", result);

        // Step 7: Return result to Gemini
        return new ToolMessage({
          content:
            typeof result === "string"
              ? result
              : JSON.stringify(result),

          tool_call_id: functionCall.id,
        });
      })
    );

    messages.push(...toolMessages);
  }

  throw new Error("Maximum agent iterations reached.");
}

runAgent().catch((error) => {
  console.error("Agent error:", error);
});
