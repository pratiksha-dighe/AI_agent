import json
import time

import pytest
from fastapi.testclient import TestClient

import db
from auth import _encode, _signature, verify_token
from main import app

SECRET = "test-secret-that-is-at-least-32-characters"


def token(customer="asha", secret=SECRET, ttl=60, alg="HS256"):
    claims = {"sub": customer, "exp": int(time.time()) + ttl}
    signed = ".".join(
        _encode(json.dumps(part).encode()) for part in ({"alg": alg}, claims)
    )
    return f"{signed}.{_signature(signed, secret)}"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("RESTAURANT_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("AUTH_SECRET", SECRET)
    with TestClient(app) as test_client:
        yield test_client


def headers(key="k1", customer="asha"):
    return {"Authorization": f"Bearer {token(customer)}", "Idempotency-Key": key}


def order(client, *lines, **kwargs):
    items = [{"itemId": item, "quantity": quantity} for item, quantity in lines]
    return client.post("/orders", json={"items": items}, headers=headers(**kwargs))


def stock(client, item_id):
    return client.get(f"/stock/{item_id}").json()["stock"]


def test_server_prices_the_order_and_reduces_stock(client):
    response = order(client, (1, 2), (4, 3))
    assert response.status_code == 201
    assert response.json()["total"] == 2 * 250 + 3 * 50
    assert response.json()["status"] == "placed"
    assert (stock(client, 1), stock(client, 4)) == (8, 17)


def test_a_price_sent_by_the_caller_is_rejected(client):
    body = {"items": [{"itemId": 1, "quantity": 1, "unitPrice": 1}]}
    assert client.post("/orders", json=body, headers=headers()).status_code == 422


def test_same_key_creates_one_order(client):
    first, second = order(client, (1, 2)), order(client, (1, 2))
    assert (first.status_code, second.status_code) == (201, 200)
    assert first.json() == second.json()
    assert stock(client, 1) == 8


def test_same_key_with_different_items_is_refused(client):
    order(client, (1, 1))
    assert order(client, (1, 2)).status_code == 409


def test_out_of_stock_changes_nothing(client):
    response = order(client, (1, 1), (2, 50))
    assert response.status_code == 422  # above the per-line limit
    response = order(client, (1, 1), (2, 6))
    assert response.status_code == 409
    assert "Only 5 of Chicken Biryani" in response.json()["detail"]
    assert (stock(client, 1), stock(client, 2)) == (10, 5)


@pytest.mark.parametrize("lines", [[], [(1, 0)], [(1, -1)], [(1, 1), (1, 1)]])
def test_invalid_orders_are_422(client, lines):
    assert order(client, *lines).status_code == 422


def test_unknown_item_is_404(client):
    assert order(client, (99, 1)).status_code == 404


def test_cancel_returns_stock_only_once(client):
    order_id = order(client, (1, 2)).json()["id"]
    for _ in range(2):
        response = client.post(f"/orders/{order_id}/cancel", headers=headers())
        assert response.json()["status"] == "cancelled"
    assert stock(client, 1) == 10


def test_cannot_cancel_once_preparing(client):
    order_id = order(client, (1, 2)).json()["id"]
    with db.connect() as conn:
        conn.execute("UPDATE orders SET status = 'preparing' WHERE id = ?", (order_id,))
    response = client.post(f"/orders/{order_id}/cancel", headers=headers())
    assert response.status_code == 409
    assert stock(client, 1) == 8


def test_other_customers_cannot_see_or_cancel(client):
    order_id = order(client, (1, 1)).json()["id"]
    stranger = headers(customer="ravi")
    assert client.get(f"/orders/{order_id}", headers=stranger).status_code == 404
    assert client.post(f"/orders/{order_id}/cancel", headers=stranger).status_code == 404


def test_identity_is_required(client):
    assert client.get("/orders/1").status_code == 401
    spoofed = {"X-Customer-Id": "asha"}  # the old header counts for nothing
    assert client.get("/orders/1", headers=spoofed).status_code == 401


@pytest.mark.parametrize(
    "bad",
    [
        "nonsense",
        "a.b.c",
        token(secret="another-secret-that-is-also-32-characters"),
        token(ttl=-1),
        token(alg="none"),
        token(customer="asha:ravi"),
        token().rsplit(".", 1)[0] + ".",  # signature removed
    ],
)
def test_untrusted_tokens_are_401(client, bad):
    response = client.get("/orders/1", headers={"Authorization": f"Bearer {bad}"})
    assert response.status_code == 401


# Made by Langchain/auth.js (tests/auth.test.js checks the same string).
NODE_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhc2hhIiwiZXhwIjoyMDAwMDAwMDAwfQ.3VPxHqYZ7K-xyayqWo65QQggUq8ZaRXx9mZGhkrHDAE"


def test_accepts_a_token_signed_by_node():
    assert verify_token(NODE_TOKEN, SECRET) == "asha"


def test_without_a_secret_nobody_gets_in(client, monkeypatch):
    monkeypatch.delenv("AUTH_SECRET")
    assert client.get("/orders/1", headers=headers()).status_code == 503
