import { getJson } from "../Langchain/apiClient.js";

export async function getStock(itemid) {
  console.log("Fetching stock for item:", itemid);

  try {
    return await getJson(`/stock/${Number(itemid)}`);
  } catch (error) {
    // A missing item is an answer for the model, not a failure.
    if (error.status === 404) {
      return { error: "Item not found" };
    }
    throw error;
  }
}
