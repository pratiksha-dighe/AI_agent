# AI Agent – Namaste Eats Restaurant Assistant

A small demo of a **tool-calling AI agent** built with the Google Gemini API (`@google/genai`). The agent plays the role of a restaurant assistant for a fictional restaurant, *Namaste Eats*. It answers questions about menu prices and stock by deciding which tools to call, running them, and composing an answer from the real results.

## How it works

```
 user question
      │
      ▼
┌───────────┐  function call   ┌──────────────────────────┐
│  Gemini   │ ───────────────► │ getMenu  → FastAPI /menu │
│  (model)  │ ◄─────────────── │ getStock → in-memory data│
└───────────┘  function result └──────────────────────────┘
      │
      ▼
 final answer
```

1. The question is sent to Gemini along with the tool declarations.
2. If Gemini requests a tool, the Node.js code executes it and sends the result back.
3. The loop repeats (up to 10 iterations) until Gemini returns a plain-text answer.

For example, to answer *"What is the price and available stock of Paneer Tikka?"* the agent first calls `getMenu` to find the item ID, then calls `getStock` with that ID.

## Project structure

| Path | Description |
|------|-------------|
| `gemini.js` | Creates the shared Gemini client; reads the API key from `.env` |
| `src/agent.js` | Full multi-step agent loop with `getMenu` and `getStock` tools |
| `src/ask.js` | Simpler single-round example using only the `getMenu` tool |
| `src/tools.js` | Tool (function) declarations given to Gemini |
| `src/menu.js` | `getMenu()` – fetches the menu from the FastAPI service |
| `src/stock.js` | `getStock(itemid)` – looks up stock from an in-memory list |
| `python-api/main.py` | FastAPI service exposing `GET /menu` |
| `Langchain/agent.js` | The same agent built with LangChain's `createAgent` |
| `Langchain/chat.js` | LangChain `bindTools` with a hand-written loop |
| `Langchain/tools.js` | LangChain tool definitions with Zod schemas |
| `Langchain/config.js` | Loads and validates settings |
| `Langchain/prompt.js` | Shared system prompt |
| `Langchain/apiClient.js` | Restaurant API calls with a timeout |
| `Langchain/logger.js` | JSON logs and the model/tool logging callback |

## Tools

| Tool | Input | Returns |
|------|-------|---------|
| `getMenu` | none | List of menu items (`id`, `name`, `price`) |
| `getStock` | `itemid` (integer) | Item with its available stock, or `{ "error": "Item not found" }` |

## Prerequisites

- Node.js 18+ (uses the built-in `fetch` and ES modules)
- Python 3.8+
- A [Gemini API key](https://aistudio.google.com/apikey)

## Setup

1. **Install Node dependencies**

   ```bash
   npm install
   ```

2. **Install Python dependencies**

   ```bash
   pip install fastapi "uvicorn[standard]"
   ```

3. **Add your API key** – create a `.env` file in the project root:

   ```env
   GEMINI_API_KEY=YOUR_GEMINI_API_KEY
   ```

   `.env` is git-ignored, so your key stays out of version control. The `src/` examples read `geminiapi_key` instead; add that name too if you run them.

## Running

1. **Start the menu API** (keep it running in its own terminal):

   ```bash
   cd python-api
   uvicorn main:app --reload
   ```

   It serves on `http://127.0.0.1:8000`; the menu is at `/menu`.

2. **Run the agent** (from the project root):

   ```bash
   node src/agent.js "What is the price and available stock of Paneer Tikka at Namaste Eats?"
   ```

   If you pass no question, this default is used. The console logs each iteration, tool call, and result, followed by the final answer.

3. **Or run the simpler single-tool example:**

   ```bash
   node src/ask.js "What is the price of paneer tikka at Namaste Eats?"
   ```

4. **Or run the LangChain versions:**

   ```bash
   npm run agent -- "What is the price of Paneer Tikka?"
   ```

   ```bash
   npm run chat -- "Check stock for Paneer Tikka"
   ```

   Logs are JSON lines on stderr; add `2>agent.log` to keep them out of the console.

## Settings (LangChain versions)

All are optional except the API key.

| Variable | Default |
|----------|---------|
| `GEMINI_API_KEY` (or `geminiapi_key`) | none |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `MODEL_MAX_RETRIES` | `2` |
| `RUN_TIMEOUT_MS` | `60000` |
| `MENU_API_URL` | `http://127.0.0.1:8000` |
| `MENU_API_TIMEOUT_MS` | `5000` |
| `MAX_ITERATIONS` | `10` |
| `LOG_LEVEL` | `info` |

`MENU_API_URL` and `MENU_API_TIMEOUT_MS` also apply to the `src/` examples.

## Sample data

| ID | Item | Price (₹) | Stock |
|----|------|-----------|-------|
| 1 | Paneer Tikka | 250 | 10 |
| 2 | Chicken Biryani | 300 | 5 |
| 3 | Veg Pulao | 200 | 8 |
| 4 | Butter Naan | 50 | 20 |

## Tech stack

- **Node.js** (ES modules) with [`@google/genai`](https://www.npmjs.com/package/@google/genai) and `dotenv`
- **Python / FastAPI** for the menu service
- The `openai` package is listed in `package.json` but isn't used by the current code.

## Configuration notes

- The model name is set by `MODEL` in `src/agent.js` (and inline in `src/ask.js`). Change it there if your account uses a different Gemini model.
- `MAX_ITERATIONS` in `src/agent.js` caps the tool-calling loop to prevent runaway calls.
- The agent's system prompt tells it never to invent prices, item IDs, or stock quantities, so answers come from tool output only.

## Ideas for extending

- Add tools such as `placeOrder` or `getOpeningHours`.
- Move stock data into the FastAPI service or a database.
- Add tests (`npm test` is currently a placeholder).

## License

ISC
