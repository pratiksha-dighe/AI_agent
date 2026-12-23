
import { getJson } from "../Langchain/apiClient.js";

export async function getMenu() {
  console.log("Fetching menu from FastAPI...");

  return await getJson("/menu");
}
