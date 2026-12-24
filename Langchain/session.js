// One customer conversation. The thread id selects its saved messages.
import { randomUUID } from "node:crypto";
import { Command, REMOVE_ALL_MESSAGES } from "@langchain/langgraph";
import { AIMessage, RemoveMessage, ToolMessage } from "@langchain/core/messages";
import { config } from "./config.js";
import { logger, LoggingCallbackHandler } from "./logger.js";
import { WRITE_TOOLS } from "./orderTools.js";

/**
 * @param agent an agent created with a checkpointer
 * @param {{ threadId?: string, customerId?: string }} [options]
 *   customerId must come from the application, never from the conversation.
 */
export function createSession(
  agent,
  { threadId = randomUUID(), customerId = config.customerId } = {}
) {
  const thread = {
    configurable: { thread_id: threadId, customer_id: customerId },
  };
  const history = async () =>
    (await agent.getState(thread)).values.messages ?? [];

  let before = []; // history as it was when the current turn started
  let pending = []; // actions waiting for the customer's decision

  async function recover() {
    const messages = await history();
    const added = messages.slice(before.length);
    const calls = added.flatMap((m) => m.tool_calls ?? []);

    let replacement = before;
    if (calls.some((call) => WRITE_TOOLS.includes(call.name))) {
      // An order may exist, so the turn must not be forgotten. Close any
      // unanswered tool call, which the model API would otherwise reject.
      const answered = new Set(added.map((m) => m.tool_call_id));
      replacement = [
        ...messages,
        ...calls
          .filter((call) => !answered.has(call.id))
          .map(
            (call) =>
              new ToolMessage({
                tool_call_id: call.id,
                name: call.name,
                status: "error",
                content: "Interrupted. The outcome is unknown.",
              })
          ),
        new AIMessage("Something went wrong before I could finish."),
      ];
    }

    await agent.updateState(thread, {
      messages: [new RemoveMessage({ id: REMOVE_ALL_MESSAGES }), ...replacement],
    });
  }

  async function run(input) {
    const requestId = randomUUID();
    try {
      const result = await agent.invoke(input, {
        ...thread,
        recursionLimit: config.maxIterations,
        // Each run gets its own time budget; waiting for approval is free.
        signal: AbortSignal.timeout(config.runTimeoutMs),
        callbacks: [new LoggingCallbackHandler(requestId)],
      });
      pending = result.__interrupt__?.flatMap((i) => i.value.actionRequests) ?? [];
      return { messages: result.messages.slice(before.length), approvals: pending };
    } catch (error) {
      pending = [];
      logger.error("agent_run_failed", { requestId, threadId, error: error.message });
      await recover();
      throw error;
    }
  }

  return {
    threadId,

    /** Returns this turn's messages, and any actions that need approval. */
    async ask(text) {
      if (pending.length) throw new Error("Answer the pending approval first");
      before = await history();
      return run({ messages: [{ role: "user", content: text }] });
    },

    /** Continue a paused turn with the customer's answer. */
    async decide(approved) {
      if (!pending.length) throw new Error("Nothing is waiting for approval");
      logger.info("approval_decision", {
        threadId,
        approved,
        actions: pending.map((action) => action.name),
      });
      const decision = approved
        ? { type: "approve" }
        : { type: "reject", message: "The customer declined. Nothing was changed." };

      return run(new Command({ resume: { decisions: pending.map(() => decision) } }));
    },
  };
}
