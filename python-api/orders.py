"""Order rules. Prices, stock and ownership are decided here, never by the model."""

import json
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Path, Response

import db
from schemas import Order, OrderCreate

router = APIRouter(prefix="/orders")

# NOT authentication: any caller can claim any id. Step 6 replaces this header
# with an identity taken from a verified token.
CustomerId = Annotated[str, Header(alias="X-Customer-Id", min_length=1, max_length=100)]
IdempotencyKey = Annotated[
    str, Header(alias="Idempotency-Key", min_length=1, max_length=200)
]
OrderId = Annotated[int, Path(gt=0, le=1_000_000_000)]


def load_order(conn, order_id: int, customer_id: str):
    row = conn.execute(
        "SELECT id, status, total FROM orders WHERE id = ? AND customer_id = ?",
        (order_id, customer_id),
    ).fetchone()
    # Someone else's order looks the same as a missing one, so ids leak nothing.
    if row is None:
        raise HTTPException(404, "Order not found")
    items = conn.execute(
        "SELECT item_id AS itemId, name, quantity, unit_price AS unitPrice "
        "FROM order_items WHERE order_id = ? ORDER BY item_id",
        (order_id,),
    ).fetchall()
    return {**dict(row), "items": [dict(item) for item in items]}


@router.post("", response_model=Order, status_code=201)
def create_order(
    body: OrderCreate,
    response: Response,
    customer_id: CustomerId,
    key: IdempotencyKey,
):
    requested = sorted((line.itemId, line.quantity) for line in body.items)
    fingerprint = json.dumps(requested)

    # Everything below is one transaction: any error undoes all of it.
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")  # one writer at a time

        previous = conn.execute(
            "SELECT id, fingerprint FROM orders "
            "WHERE customer_id = ? AND idempotency_key = ?",
            (customer_id, key),
        ).fetchone()
        if previous:
            if previous["fingerprint"] != fingerprint:
                raise HTTPException(409, "Idempotency key reused for another order")
            response.status_code = 200
            return load_order(conn, previous["id"], customer_id)

        lines = []
        for item_id, quantity in requested:
            item = conn.execute(
                "SELECT name, price, stock FROM menu_items WHERE id = ?", (item_id,)
            ).fetchone()
            if item is None:
                raise HTTPException(404, f"Item {item_id} not found")
            if item["stock"] < quantity:
                raise HTTPException(
                    409, f"Only {item['stock']} of {item['name']} in stock"
                )
            conn.execute(
                "UPDATE menu_items SET stock = stock - ? WHERE id = ?",
                (quantity, item_id),
            )
            lines.append((item_id, item["name"], quantity, item["price"]))

        total = sum(quantity * price for _, _, quantity, price in lines)
        order_id = conn.execute(
            "INSERT INTO orders (customer_id, idempotency_key, fingerprint, status, total) "
            "VALUES (?, ?, ?, 'placed', ?)",
            (customer_id, key, fingerprint, total),
        ).lastrowid
        conn.executemany(
            "INSERT INTO order_items (order_id, item_id, name, quantity, unit_price) "
            "VALUES (?, ?, ?, ?, ?)",
            [(order_id, *line) for line in lines],
        )
        return load_order(conn, order_id, customer_id)


@router.get("/{order_id}", response_model=Order)
def get_order(order_id: OrderId, customer_id: CustomerId):
    with db.connect() as conn:
        return load_order(conn, order_id, customer_id)


@router.post("/{order_id}/cancel", response_model=Order)
def cancel_order(order_id: OrderId, customer_id: CustomerId):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        order = load_order(conn, order_id, customer_id)

        # Cancelling twice is harmless and must not return the stock twice.
        if order["status"] == "cancelled":
            return order
        if order["status"] != "placed":
            raise HTTPException(
                409, f"Order is {order['status']} and can no longer be cancelled"
            )

        conn.executemany(
            "UPDATE menu_items SET stock = stock + ? WHERE id = ?",
            [(line["quantity"], line["itemId"]) for line in order["items"]],
        )
        conn.execute("UPDATE orders SET status = 'cancelled' WHERE id = ?", (order_id,))
        return {**order, "status": "cancelled"}
