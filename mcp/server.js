// Learning exercise: the restaurant's lookups as an MCP server (stdio).
// Any MCP client can use these tools without knowing this codebase.
//
// Read-only on purpose. A server cannot make sure a client asks the customer
// before calling a tool, so ordering stays in the app, which does.
//
// stdout carries the protocol, so nothing here may print to it.
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getJson } from "../Langchain/apiClient.js";

const asText = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });

export function createMcpServer() {
  const server = new McpServer({ name: "namaste-eats", version: "1.0.0" });

  server.registerTool(
    "getMenu",
    {
      description: "List the menu: item id, name and price in rupees.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => asText(await getJson("/menu"))
  );

  server.registerTool(
    "getStock",
    {
      description: "How many of one menu item are in stock right now.",
      inputSchema: { itemId: z.number().int().positive().describe("ID from getMenu") },
      annotations: { readOnlyHint: true },
    },
    // A thrown error reaches the client as a tool result marked isError.
    async ({ itemId }) => asText(await getJson(`/stock/${itemId}`))
  );

  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await createMcpServer().connect(new StdioServerTransport());
}
