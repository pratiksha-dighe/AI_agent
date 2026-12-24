"""Response shapes. FastAPI validates against these and documents them."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class MenuItem(BaseModel):
    id: int = Field(gt=0)
    name: str
    price: int = Field(gt=0, description="Price in rupees")


class StockLevel(BaseModel):
    id: int = Field(gt=0)
    name: str
    stock: int = Field(ge=0)


class OrderLineRequest(BaseModel):
    # Unknown fields, such as a price, are refused rather than ignored.
    model_config = ConfigDict(extra="forbid")

    itemId: int = Field(gt=0, le=1_000_000)
    quantity: int = Field(gt=0, le=20)


class OrderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[OrderLineRequest] = Field(min_length=1, max_length=10)

    @field_validator("items")
    @classmethod
    def no_repeated_items(cls, items):
        if len({line.itemId for line in items}) != len(items):
            raise ValueError("Each item may appear once; use quantity instead")
        return items


class OrderLine(BaseModel):
    itemId: int
    name: str
    quantity: int
    unitPrice: int


class Order(BaseModel):
    id: int
    status: Literal["placed", "preparing", "ready", "completed", "cancelled"]
    total: int
    items: list[OrderLine]
