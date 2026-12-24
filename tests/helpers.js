import { createServer } from "node:http";

export const MENU = [
  { id: 1, name: "Paneer Tikka", price: 250 },
  { id: 2, name: "Chicken Biryani", price: 300 },
  { id: 3, name: "Veg Pulao", price: 200 },
  { id: 4, name: "Butter Naan", price: 50 },
];

const STOCK = { 1: 10, 2: 5, 3: 8, 4: 20 };

// Enough of the order API for tests. The real rules are tested with pytest.
function restaurant(orders) {
  const byKey = new Map();

  return async (req, res) => {
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    const [, resource, id, action] = req.url.split("/");

    if (resource === "menu") return send(200, MENU);

    if (resource === "stock") {
      const item = MENU.find((entry) => entry.id === Number(id));
      return item
        ? send(200, { id: item.id, name: item.name, stock: STOCK[item.id] })
        : send(404, { detail: "Item not found" });
    }

    if (!req.headers.authorization?.startsWith("Bearer ")) {
      return send(401, { detail: "Not signed in" });
    }

    if (req.method === "POST" && !id) {
      const chunks = await req.toArray();
      const { items } = JSON.parse(Buffer.concat(chunks).toString());
      const key = req.headers["idempotency-key"];
      if (byKey.has(key)) return send(200, byKey.get(key));

      const short = items.find((line) => line.quantity > STOCK[line.itemId]);
      if (short) return send(409, { detail: `Only ${STOCK[short.itemId]} in stock` });

      const lines = items.map((line) => {
        const item = MENU.find((entry) => entry.id === line.itemId);
        return { ...line, name: item.name, unitPrice: item.price };
      });
      const order = {
        id: orders.length + 1,
        status: "placed",
        total: lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0),
        items: lines,
      };
      orders.push(order);
      byKey.set(key, order);
      return send(201, order);
    }

    const order = orders.find((entry) => entry.id === Number(id));
    if (!order) return send(404, { detail: "Order not found" });
    if (action === "cancel") order.status = "cancelled";
    return send(200, order);
  };
}

// A stand-in for the FastAPI service, so tests need no Python.
export async function startMenuServer(handler) {
  const orders = [];
  const server = createServer(handler ?? restaurant(orders));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    orders,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
