import { useEffect, useRef, useState } from "react";
import { post } from "./api.js";

const EXAMPLES = ["What is on the menu?", "Order two Veg Pulao", "Is Paneer Tikka in stock?"];

export default function App() {
  // sessionStorage: the token is forgotten when the tab closes.
  const [token, setToken] = useState(() => sessionStorage.getItem("token") ?? "");
  const [notice, setNotice] = useState("");

  function signIn(value) {
    sessionStorage.setItem("token", value);
    setNotice("");
    setToken(value);
  }

  function signOut(reason = "") {
    sessionStorage.removeItem("token");
    setNotice(reason);
    setToken("");
  }

  return token ? (
    <Chat token={token} onSignOut={signOut} />
  ) : (
    <SignIn notice={notice} onSignIn={signIn} />
  );
}

function SignIn({ notice, onSignIn }) {
  const [value, setValue] = useState("");

  function submit(event) {
    event.preventDefault();
    if (value.trim()) onSignIn(value.trim());
  }

  return (
    <main className="signin">
      <h1>Namaste Eats</h1>
      {notice && <p className="error" role="alert">{notice}</p>}
      <p>Paste a development token. Create one in the project folder:</p>
      <code>npm run --silent token -- asha</code>
      <form onSubmit={submit}>
        <input
          type="password"
          aria-label="Token"
          placeholder="Token"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button>Sign in</button>
      </form>
    </main>
  );
}

function Chat({ token, onSignOut }) {
  const [messages, setMessages] = useState([]);
  const [sessionId, setSessionId] = useState(() => crypto.randomUUID());
  const [approval, setApproval] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef(null);

  useEffect(() => {
    // Braces matter: an effect may only return a clean-up function.
    end.current?.scrollIntoView();
  }, [messages, approval, busy]);

  const add = (from, content) => setMessages((all) => [...all, { from, content }]);

  async function call(path, body) {
    setBusy(true);
    try {
      const result = await post(path, token, body);
      setApproval(result.approval);
      if (result.reply !== null) add("agent", result.reply);
    } catch (error) {
      if (error.status === 401) return onSignOut("Your token was not accepted. It may have expired.");
      add("error", error.message);
      // The server gave up on this action, so it can no longer be answered.
      if (error.status === 502 || error.message.includes("approval")) setApproval(null);
    } finally {
      setBusy(false);
    }
  }

  function send(message) {
    if (!message.trim() || busy || approval) return;
    add("you", message.trim());
    setText("");
    call("/chat", { sessionId, message: message.trim() });
  }

  function decide(approved) {
    add("you", approved ? "Approved" : "Declined");
    call("/chat/approve", { sessionId, approvalId: approval.id, approved });
  }

  function newConversation() {
    setSessionId(crypto.randomUUID());
    setMessages([]);
    setApproval(null);
  }

  return (
    <main className="chat">
      <header>
        <h1>Namaste Eats</h1>
        <button className="plain" onClick={newConversation} disabled={busy}>New chat</button>
        <button className="plain" onClick={() => onSignOut()}>Sign out</button>
      </header>

      <section className="messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="examples">
            <p>Ask about the menu or place an order.</p>
            {EXAMPLES.map((example) => (
              <button key={example} className="plain" onClick={() => send(example)}>
                {example}
              </button>
            ))}
          </div>
        )}
        {messages.map((message, index) => (
          <p key={index} className={`bubble ${message.from}`}>{message.content}</p>
        ))}
        {approval && (
          <div className="approval">
            {approval.actions.map((action, index) => (
              <p key={index}>{action.description}</p>
            ))}
            <button onClick={() => decide(true)} disabled={busy}>Approve</button>
            <button className="plain" onClick={() => decide(false)} disabled={busy}>Decline</button>
          </div>
        )}
        {busy && <p className="bubble agent">Thinking…</p>}
        <div ref={end} />
      </section>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send(text);
        }}
      >
        <input
          aria-label="Message"
          placeholder={approval ? "Approve or decline first" : "Type a message"}
          value={text}
          maxLength={2000}
          disabled={Boolean(approval)}
          onChange={(e) => setText(e.target.value)}
        />
        <button disabled={busy || Boolean(approval) || !text.trim()}>Send</button>
      </form>
    </main>
  );
}
