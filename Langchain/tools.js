
import { tool } from "@langchain/core/tools";
import { z } from "zod";

import { getMenu } from "../src/menu.js";
import { getStock } from "../src/stock.js";

export const getMenuTool = tool(
  async () => {
    const result = await getMenu();
    return JSON.stringify(result);
  },
  {
    name: "getMenu",
    description: "Get the complete restaurant menu with item IDs and prices.",
    schema: z.object({}),
  }
);

export const getStockTool = tool(
  async ({ itemid }) => {
    const result = await getStock(itemid);
    return JSON.stringify(result);
  },
  {
    name: "getStock",
    description: "Get available stock for a menu item using its item ID.",
    schema: z.object({
      itemid: z.number().int().positive().describe("The menu item ID"),
    }),
  }
);
