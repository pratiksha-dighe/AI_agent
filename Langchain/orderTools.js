// Order tools. The model chooses items and quantities; it never chooses the
// price, the customer or the idempotency key.
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getJson, requestJson } from "./apiClient.js";

const orderId = z.number().int().positive().describe("The order number");

const orderItems = z
  .array(
    z.object({
      itemId: z.number().int().positive().describe("Menu item ID from getMenu"),
      quantity: z.number().int().positive().max(20),
    })
  )
  .min(1)
  .max(10);

// Identity comes from the application, not from anything the model writes.
// The agent only passes on the caller's token; the API decides who it belongs to.
function authHeaders(runtime) {
  const token = runtime.context?.authToken;
  if (!token) throw new Error("No customer is signed in");
  return { Authorization: `Bearer ${token}` };
}

export const createOrderTool = tool(
  async ({ items }, runtime) => {
    // The same tool call always produces the same key, so sending it again
    // cannot create a second order.
    const key = `${runtime.configurable.thread_id}:${runtime.toolCall.id}`;
    const send = () =>
      requestJson("/orders", {
        method: "POST",
        body: { items },
        headers: { ...authHeaders(runtime), "Idempotency-Key": key },
      });

    try {
      return JSON.stringify(await send());
    } catch (error) {
      if (error.status) throw error; // the API answered: a definite refusal
    }
    // No answer: the order may or may not exist. Retrying is safe with the key.
    try {
      return JSON.stringify(await send());
    } catch (error) {
      if (error.status) throw error;
      throw new Error(
        `${error.message}. It is unknown whether the order was placed. ` +
          "Do not call createOrder again; tell the customer to check with staff."
      );
    }
  },
  {
    name: "createOrder",
    description: "Place a food order. The customer is asked to approve it first.",
    schema: z.object({ items: orderItems }),
  }
);

export const getOrderStatusTool = tool(
  async ({ orderId }, runtime) =>
    JSON.stringify(
      await requestJson(`/orders/${orderId}`, { headers: authHeaders(runtime) })
    ),
  {
    name: "getOrderStatus",
    description: "Get the status, items and total of the customer's order.",
    schema: z.object({ orderId }),
  }
);

export const cancelOrderTool = tool(
  async ({ orderId }, runtime) =>
    JSON.stringify(
      await requestJson(`/orders/${orderId}/cancel`, {
        method: "POST",
        headers: authHeaders(runtime),
      })
    ),
  {
    name: "cancelOrder",
    description: "Cancel an order. The customer is asked to approve it first.",
    schema: z.object({ orderId }),
  }
);

export const orderTools = [createOrderTool, getOrderStatusTool, cancelOrderTool];
export const WRITE_TOOLS = ["createOrder", "cancelOrder"];

/** What the customer reads before approving. Built by code, not by the model. */
export async function describeAction({ name, args }) {
  if (name === "cancelOrder") return `Cancel order #${args.orderId}`;

  const menu = await getJson("/menu").catch(() => []);
  let total = 0;
  const lines = (args.items ?? []).map(({ itemId, quantity }) => {
    const item = menu.find((entry) => entry.id === itemId);
    total += item ? item.price * quantity : NaN;
    return item
      ? `${quantity} x ${item.name} at ₹${item.price}`
      : `${quantity} x item #${itemId} (price unavailable)`;
  });
  const sum = Number.isNaN(total) ? "unavailable" : `₹${total}`;

  return `Place this order?\n  ${lines.join("\n  ")}\n  Total: ${sum}`;
}
