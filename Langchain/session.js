// One customer conversation. The thread id selects its saved messages.
// Everything is read from the checkpointer, so with a database checkpointer a
// session, including a waiting approval, survives a restart.
import { randomUUID } from "node:crypto";
import { Command, REMOVE_ALL_MESSAGES } from "@langchain/langgraph";
import { AIMessage, RemoveMessage, ToolMessage } from "@langchain/core/messages";
import { config } from "./config.js";
import { logger, LoggingCallbackHandler } from "./logger.js";
import { WRITE_TOOLS } from "./orderTools.js";

/** The request does not fit the conversation's current state. */
export class SessionStateError extends Error {}

const interruptsOf = (snapshot) =>
  (snapshot.tasks ?? []).flatMap((task) => task.interrupts ?? []);

const beforeLastTurn = (messages) =>
  messages.slice(0, Math.max(0, messages.findLastIndex((m) => m.type === "human")));

function unanswered(messages) {
  const answered = new Set(messages.map((m) => m.tool_call_id));
  return messages
    .flatMap((m) => m.tool_calls ?? [])
    .filter((call) => !answered.has(call.id));
}

/**
 * @param agent an agent created with a checkpointer
 * @param {{ threadId?: string, authToken?: string }} [options]
 *   authToken proves who the customer is. It goes to the tools as run context,
 *   which is neither shown to the model nor saved with the conversation.
 */
export function createSession(agent, { threadId = randomUUID(), authToken } = {}) {
  const thread = { configurable: { thread_id: threadId } };
  const snapshot = () => agent.getState(thread);

  async function recover(before) {
    const messages = (await snapshot()).values.messages ?? [];
    const added = messages.slice(before.length);
    const calls = added.flatMap((m) => m.tool_calls ?? []);

    let replacement = before;
    if (calls.some((call) => WRITE_TOOLS.includes(call.name))) {
      // An order may exist, so the turn must not be forgotten. Close any
      // unanswered tool call, which the model API would otherwise reject.
      replacement = [
        ...messages,
        ...unanswered(messages).map(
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

  async function run(input, before) {
    const requestId = randomUUID();
    try {
      const result = await agent.invoke(input, {
        ...thread,
        context: { authToken },
        recursionLimit: config.maxIterations,
        // Each run gets its own time budget; waiting for approval is free.
        signal: AbortSignal.timeout(config.runTimeoutMs),
        callbacks: [new LoggingCallbackHandler(requestId)],
      });
      const [interrupt] = result.__interrupt__ ?? [];
      return {
        messages: result.messages.slice(before.length),
        approvals: interrupt?.value.actionRequests ?? [],
        approvalId: interrupt?.id,
      };
    } catch (error) {
      logger.error("agent_run_failed", { requestId, threadId, error: error.message });
      await recover(before);
      throw error;
    }
  }

  return {
    threadId,

    /** Returns this turn's messages, and any actions that need approval. */
    async ask(text) {
      let state = await snapshot();
      if (interruptsOf(state).length) {
        throw new SessionStateError("Answer the pending approval first");
      }
      // A process that died mid-turn leaves a tool call with no result.
      const messages = state.values.messages ?? [];
      if (unanswered(messages).length) {
        await recover(beforeLastTurn(messages));
        state = await snapshot();
      }
      return run(
        { messages: [{ role: "user", content: text }] },
        state.values.messages ?? []
      );
    },

    /**
     * Continue a paused turn with the customer's answer.
     * Pass approvalId so a late or repeated answer cannot approve a newer action.
     */
    async decide(approved, approvalId) {
      const state = await snapshot();
      const [interrupt] = interruptsOf(state);
      if (!interrupt) throw new SessionStateError("Nothing is waiting for approval");
      if (approvalId && approvalId !== interrupt.id) {
        throw new SessionStateError("That approval is no longer current");
      }

      const actions = interrupt.value.actionRequests;
      logger.info("approval_decision", {
        threadId,
        approved,
        actions: actions.map((action) => action.name),
      });
      const decision = approved
        ? { type: "approve" }
        : { type: "reject", message: "The customer declined. Nothing was changed." };

      return run(
        new Command({ resume: { decisions: actions.map(() => decision) } }),
        beforeLastTurn(state.values.messages)
      );
    },
  };
}
