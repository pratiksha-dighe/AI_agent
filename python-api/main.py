
from fastapi import FastAPI

app = FastAPI()

menu = [
    {"id": 1, "name": "Paneer Tikka", "price": 250},
    {"id": 2, "name": "Chicken Biryani", "price": 300},
    {"id": 3, "name": "Veg Pulao", "price": 200},
    {"id": 4, "name": "Butter Naan", "price": 50},
]

@app.get("/menu")
async def get_menu():
    print("Fetching menu...")
    return menu
