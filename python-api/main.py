from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import FastAPI, HTTPException, Path

import db
import orders
from schemas import MenuItem, StockLevel


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


app = FastAPI(lifespan=lifespan)
app.include_router(orders.router)


# Plain "def" handlers run in a thread pool, so blocking SQLite calls
# do not stall the event loop.
@app.get("/menu", response_model=list[MenuItem])
def get_menu():
    return db.list_menu()


@app.get("/stock/{item_id}", response_model=StockLevel)
def get_stock(item_id: Annotated[int, Path(gt=0, le=1_000_000)]):
    item = db.find_stock(item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return item
