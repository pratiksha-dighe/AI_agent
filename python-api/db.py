"""SQLite access. The database file is the single source of truth."""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DEFAULT_PATH = Path(__file__).with_name("restaurant.db")

SEED = [
    (1, "Paneer Tikka", 250, 10),
    (2, "Chicken Biryani", 300, 5),
    (3, "Veg Pulao", 200, 8),
    (4, "Butter Naan", 50, 20),
]


@contextmanager
def connect():
    """One connection per request: commit on success, roll back on error."""
    conn = sqlite3.connect(os.getenv("RESTAURANT_DB") or DEFAULT_PATH)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_db():
    """Create the tables and add missing seed rows. Existing rows are kept."""
    with connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS menu_items (
                id    INTEGER PRIMARY KEY,
                name  TEXT    NOT NULL UNIQUE,
                price INTEGER NOT NULL CHECK (price > 0),
                stock INTEGER NOT NULL CHECK (stock >= 0)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS orders (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                customer_id     TEXT    NOT NULL,
                idempotency_key TEXT    NOT NULL,
                fingerprint     TEXT    NOT NULL,
                status          TEXT    NOT NULL,
                total           INTEGER NOT NULL CHECK (total > 0),
                created_at      TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (customer_id, idempotency_key)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS order_items (
                order_id   INTEGER NOT NULL REFERENCES orders (id),
                item_id    INTEGER NOT NULL,
                name       TEXT    NOT NULL,
                quantity   INTEGER NOT NULL CHECK (quantity > 0),
                unit_price INTEGER NOT NULL,
                PRIMARY KEY (order_id, item_id)
            )
            """
        )
        conn.executemany(
            "INSERT OR IGNORE INTO menu_items (id, name, price, stock) VALUES (?, ?, ?, ?)",
            SEED,
        )


def list_menu():
    with connect() as conn:
        rows = conn.execute("SELECT id, name, price FROM menu_items ORDER BY id")
        return [dict(row) for row in rows]


def find_stock(item_id: int):
    with connect() as conn:
        # "?" keeps input out of the SQL text, which prevents SQL injection.
        row = conn.execute(
            "SELECT id, name, stock FROM menu_items WHERE id = ?", (item_id,)
        ).fetchone()
        return dict(row) if row else None
