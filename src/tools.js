
export const getMenuTool = {
  name: "getMenu",
  description:
    "Fetches the complete restaurant menu, including food item names and prices.",
  parametersJsonSchema: {
    type: "object",
    properties: {},
  },
};

export const getStockTool = {
  name: "getStock",
  description: "Get available stock for a restaurant menu item using its item ID.",
  parametersJsonSchema: {
    type: "object",
    properties: {
      itemid: {
        type: "integer",
        description: "The ID of the menu item",
      },
    },
    required: ["itemid"],
  },
};
