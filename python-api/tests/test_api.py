import pytest
from fastapi.testclient import TestClient

import db
from main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    # A fresh database per test, never the real one.
    monkeypatch.setenv("RESTAURANT_DB", str(tmp_path / "test.db"))
    with TestClient(app) as test_client:
        yield test_client


def test_menu_lists_seeded_items_without_stock(client):
    response = client.get("/menu")
    assert response.status_code == 200
    assert response.json()[0] == {"id": 1, "name": "Paneer Tikka", "price": 250}
    assert len(response.json()) == 4


def test_stock_for_a_known_item(client):
    assert client.get("/stock/1").json() == {"id": 1, "name": "Paneer Tikka", "stock": 10}


def test_unknown_item_is_404(client):
    response = client.get("/stock/99")
    assert response.status_code == 404
    assert response.json() == {"detail": "Item not found"}


@pytest.mark.parametrize("item_id", ["0", "-1", "abc", "1.5", "99999999999999999999"])
def test_invalid_item_id_is_422(client, item_id):
    assert client.get(f"/stock/{item_id}").status_code == 422


def test_restarting_keeps_changed_stock(client):
    with db.connect() as conn:
        conn.execute("UPDATE menu_items SET stock = 3 WHERE id = 1")
    db.init_db()
    assert client.get("/stock/1").json()["stock"] == 3


def test_database_refuses_negative_stock(client):
    with pytest.raises(Exception, match="CHECK constraint"):
        with db.connect() as conn:
            conn.execute("UPDATE menu_items SET stock = -1 WHERE id = 1")
