# AI Agent – Namaste Eats Restaurant Assistant

A small demo of a **tool-calling AI agent** built with the Google Gemini API (`@google/genai`). The agent plays the role of a restaurant assistant for a fictional restaurant, *Namaste Eats*. It answers questions about menu prices and stock by deciding which tools to call, running them, and composing an answer from the real results.

## How it works

```
 user question
      │
      ▼
┌───────────┐  function call   ┌──────────────────────────┐
│  Gemini   │ ───────────────► │ getMenu  → FastAPI /menu │
│  (model)  │ ◄─────────────── │ getStock → FastAPI /stock│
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
| `src/stock.js` | `getStock(itemid)` – fetches stock from the FastAPI service |
| `python-api/main.py` | FastAPI service exposing `GET /menu` and `GET /stock/{id}` |
| `python-api/db.py` | SQLite storage and seed data |
| `python-api/schemas.py` | Pydantic response models |
| `Langchain/agent.js` | The same agent built with LangChain's `createAgent` |
| `Langchain/chat.js` | LangChain `bindTools` with a hand-written loop |
| `Langchain/tools.js` | LangChain tool definitions with Zod schemas |
| `Langchain/config.js` | Loads and validates settings |
| `Langchain/prompt.js` | Shared system prompt |
| `Langchain/apiClient.js` | Restaurant API calls with a timeout |
| `Langchain/logger.js` | JSON logs and the model/tool logging callback |
| `Langchain/restaurantAgent.js` | Builds the `createAgent` agent for the CLI, tests and evals |
| `Langchain/cli.js` | Interactive chat with memory |
| `Langchain/session.js` | One conversation, rolled back if a turn fails |
| `Langchain/history.js` | Limits how many turns the model is sent |
| `Langchain/orderTools.js` | Create, check and cancel orders |
| `Langchain/server.js` | HTTP chat API with sign-in, rate limit and saved sessions |
| `Langchain/auth.js`, `python-api/auth.py` | Sign and verify sign-in tokens |
| `python-api/orders.py` | Order rules, pricing and idempotency |
| `Langchain/orderGraph.js` | Learning exercise: ordering as a hand-built LangGraph |
| `web/` | React chat page |
| `mcp/server.js` | Learning exercise: menu and stock as MCP tools |
| `tests/` | Offline unit tests with a fake model |
| `evals/` | Evaluation cases, scoring and baseline |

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
   pip install -r python-api/requirements.txt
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

5. **Or chat with memory:**

   ```bash
   npm run cli
   ```

   You can order, for example "Order two Veg Pulao". Nothing is written until you type `yes`.

   Type `/new` to start a new conversation or `/exit` to quit. Memory in this local chat is held in the process, so it is lost on exit.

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
| `MAX_ITERATIONS` | `25` |
| `MAX_HISTORY_TURNS` | `10` |
| `CUSTOMER_ID` | `demo-customer` (who the local chat signs in as) |
| `AUTH_SECRET` | none; at least 32 characters, needed for orders |
| `CHAT_PORT` | `3000` |
| `CHAT_DB` | `chat.db` in the project root |
| `RATE_LIMIT_PER_MINUTE` | `20` per customer |
| `LOG_LEVEL` | `info` (`warn` in the chat) |

`MENU_API_URL` and `MENU_API_TIMEOUT_MS` also apply to the `src/` examples.

## Orders

| Endpoint | Purpose |
|----------|---------|
| `POST /orders` | Create; needs an `Idempotency-Key` header |
| `GET /orders/{id}` | Status of your own order |
| `POST /orders/{id}/cancel` | Cancel while the status is `placed` |

All three need `Authorization: Bearer <token>`. The customer is taken from the signed token.

## Sign-in

Orders need a secret shared by the Node and Python services. Create it once, in `.env`:

```bash
printf '\nAUTH_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env
```

The Node code reads `.env` itself. Export the variables before starting the API:

```bash
set -a; source .env; set +a; uvicorn main:app --app-dir python-api --reload
```

There is no login service. `npm run token -- asha` issues a one-hour token for development, so whoever holds `AUTH_SECRET` can sign in as anyone.

## Chat API

With the restaurant API running, start the chat server (`127.0.0.1:3000`):

```bash
npm run server
```

```bash
TOKEN=$(npm run --silent token -- asha)
```

```bash
curl -H "Authorization: Bearer $TOKEN" -d '{"message":"Order two Veg Pulao"}' http://127.0.0.1:3000/chat
```

| Endpoint | Body | Purpose |
|----------|------|---------|
| `POST /chat` | `message`, optional `sessionId` | Ask; returns `reply`, or `approval` if an action is waiting |
| `POST /chat/approve` | `sessionId`, `approvalId`, `approved` | Answer a waiting action |
| `GET /health` | | Liveness check |

Conversations are saved in `chat.db`, so they survive restarts. It holds what customers typed and is never cleaned up. The rate limit and the one-request-per-session lock are held in memory, so they only work with a single server process.

## Web UI

A small React chat page in `web/`. Start the restaurant API and the chat server first, then:

```bash
npm install --prefix web
```

```bash
npm run dev --prefix web
```

Open `http://localhost:5173` and paste a token from `npm run --silent token -- asha`. Actions that change an order show **Approve** and **Decline** buttons.

The token is kept until the tab closes. Reloading the page clears the chat from the screen. This is a development setup: there is no login page, and the Vite dev server forwards `/api` to the chat server (`CHAT_URL` to change it).

## Learning exercises

Neither is needed by the app.

**Hand-built LangGraph.** The code fixes the steps (read, check stock, confirm, place) and the model only turns a sentence into item ids. Needs the API running, a Gemini key and `AUTH_SECRET`:

```bash
npm run order -- "two veg pulao and four butter naan"
```

**MCP server.** Offers `getMenu` and `getStock` to any MCP client over stdio. It has no ordering, because a server cannot make a client ask the customer first. A client configuration looks like this, with your own path:

```json
{
  "mcpServers": {
    "namaste-eats": { "command": "node", "args": ["/path/to/project/mcp/server.js"] }
  }
}
```

The restaurant API must be running.

## Testing and evaluation

Unit tests need no API key, network or Python:

```bash
npm test
```

Evaluations call the real model (using your quota) against a built-in menu stub, then compare with `evals/baseline.json`:

```bash
npm run eval -- --runs 3
```

The runner stays under 12 model requests a minute (the free tier allows 15); raise it with `--rpm` on a paid key. Add `--save-baseline` to replace the baseline. Add cases to `evals/cases.jsonl`. The hallucination check only verifies numbers, so read `evals/last-run.json` when judging a change.

## Data

The API stores menu and stock in `python-api/restaurant.db` (SQLite), creating and seeding it on first start. Delete the file to reset the data.

Run the API tests from the project root:

```bash
python -m pytest python-api
```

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

## License

ISC
