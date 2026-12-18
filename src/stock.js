const stock = [
  { id: 1, name: "Paneer Tikka", stock: 10 },
  { id: 2, name: "Chicken Biryani", stock: 5 },
  { id: 3, name: "Veg Pulao", stock: 8 },
  { id: 4, name: "Butter Naan", stock: 20 },
];

export async function getStock(itemid) {
  console.log("Fetching stock for item:", itemid);

  const item = stock.find((item) => item.id === Number(itemid));

  if (!item) {
    return { error: "Item not found" };
  }

  return item;
}