
import { randomUUID } from "node:crypto";
import { createAgent } from "langchain";
import { ChatGoogle } from "@langchain/google";
import { getMenuTool, getStockTool } from "./tools.js";
import { config, requireApiKey } from "./config.js";
import { logger, LoggingCallbackHandler } from "./logger.js";
import { SYSTEM_PROMPT } from "./prompt.js";

// Initialize Gemini through LangChain
const model = new ChatGoogle({
  model: config.model,
  apiKey: requireApiKey(),
  temperature: 0,
  maxRetries: config.modelMaxRetries,
});

// Create agent
const agent = createAgent({
  model,
  tools: [getMenuTool, getStockTool],
  systemPrompt: SYSTEM_PROMPT,
});

// Read user question from CLI
const question =
  process.argv.slice(2).join(" ") ||
  "What is the price of Paneer Tikka?";

// Invoke agent
const requestId = randomUUID();
let result;

try {
  result = await agent.invoke(
    {
      messages: [
        {
          role: "user",
          content: question,
        },
      ],
    },
    {
      recursionLimit: config.maxIterations,
      // Cancels the whole run, including a model call that hangs.
      signal: AbortSignal.timeout(config.runTimeoutMs),
      callbacks: [new LoggingCallbackHandler(requestId)],
    }
  );
} catch (error) {
  logger.error("agent_run_failed", { requestId, error: error.message });
  console.log("Sorry, I couldn't complete that request. Please try again.");
  process.exit(1);
}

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
console.log(result.messages.at(-1)?.text);
