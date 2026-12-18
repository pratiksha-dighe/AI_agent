
export async function getMenu() {
  console.log("Fetching menu from FastAPI...");

  const response = await fetch(
    "http://127.0.0.1:8000/menu"
  );

  if (!response.ok) {
    throw new Error("Failed to fetch menu");
  }

  return await response.json();
}
