import { createMiddleware } from "langchain";

/**
 * Sends the model only the last few turns. The full history stays in memory.
 * Cutting at a customer message keeps each tool call with its result.
 */
export function limitHistory(maxTurns) {
  return createMiddleware({
    name: "limitHistory",
    wrapModelCall: (request, handler) => {
      const turnStarts = request.messages.flatMap((message, index) =>
        message.type === "human" ? [index] : []
      );
      const from = turnStarts.at(-maxTurns) ?? 0;

      return handler({ ...request, messages: request.messages.slice(from) });
    },
  });
}
