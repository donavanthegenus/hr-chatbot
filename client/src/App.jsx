import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

const WELCOME_MESSAGE = {
  id: "welcome",
  role: "assistant",
  content:
    "Hello! I'm your HR Policy Assistant. I can help you find information about company policies, benefits, time off, and more. What would you like to know?",
  done: true,
};

function SendIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      width="20"
      height="20"
    >
      <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
    </svg>
  );
}

function LogoIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      fill="none"
      width="40"
      height="40"
    >
      <rect width="40" height="40" rx="10" fill="#2563EB" />
      <path
        d="M12 28V14h4l4 8 4-8h4v14h-3V19l-3.5 7h-3L15 19v9h-3z"
        fill="white"
      />
    </svg>
  );
}

function ThinkingDots() {
  return (
    <span className="thinking-dots" aria-label="Thinking">
      <span />
      <span />
      <span />
    </span>
  );
}

function AssistantContent({ content, done }) {
  if (!content && !done) return <ThinkingDots />;
  return (
    <>
      <div className="md"><ReactMarkdown>{content}</ReactMarkdown></div>
      {!done && content && <span className="cursor" aria-hidden="true" />}
    </>
  );
}

function Message({ msg }) {
  const isUser = msg.role === "user";
  return (
    <div className={`message-row ${isUser ? "user-row" : "assistant-row"}`}>
      {!isUser && (
        <div className="avatar assistant-avatar" aria-hidden="true">
          HR
        </div>
      )}
      <div className={`bubble ${isUser ? "user-bubble" : "assistant-bubble"}`}>
        {isUser ? (
          msg.content
        ) : (
          <AssistantContent content={msg.content} done={msg.done} />
        )}
      </div>
      {isUser && (
        <div className="avatar user-avatar" aria-hidden="true">
          You
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const abortRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!isLoading) inputRef.current?.focus();
  }, [isLoading]);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || isLoading) return;

    setError(null);
    setInput("");
    setIsLoading(true);

    const userMsg = { id: Date.now(), role: "user", content: text, done: true };
    const assistantId = Date.now() + 1;
    const assistantMsg = {
      id: assistantId,
      role: "assistant",
      content: "",
      done: false,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    // Build the conversation history for the API (exclude the welcome message
    // and the in-progress assistant placeholder)
    const history = [...messages, userMsg]
      .filter((m) => m.id !== "welcome")
      .map((m) => ({ role: m.role, content: m.content }));

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === "delta") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + event.text }
                    : m
                )
              );
            } else if (event.type === "done") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, done: true } : m
                )
              );
            } else if (event.type === "error") {
              setError(event.message);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content:
                          "Sorry, something went wrong. Please try again.",
                        done: true,
                      }
                    : m
                )
              );
            }
          } catch {
            // ignore malformed SSE lines
          }
        }
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      setError("Could not connect to the server. Is it running?");
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: "Sorry, I couldn't connect to the server. Please try again.",
                done: true,
              }
            : m
        )
      );
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleClearChat = () => {
    abortRef.current?.abort();
    setMessages([WELCOME_MESSAGE]);
    setError(null);
    setIsLoading(false);
  };

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-inner">
          <div className="header-brand">
            <LogoIcon />
            <div>
              <h1 className="header-title">HR Policy Assistant</h1>
              <p className="header-subtitle">Acme Corporation</p>
            </div>
          </div>
          <button
            className="clear-btn"
            onClick={handleClearChat}
            title="Clear conversation"
          >
            New Chat
          </button>
        </div>
      </header>

      {/* Chat window */}
      <main className="chat-container" role="log" aria-live="polite">
        <div className="messages">
          {messages.map((msg) => (
            <Message key={msg.id} msg={msg} />
          ))}
          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Input area */}
      <footer className="footer">
        {error && (
          <div className="error-banner" role="alert">
            <strong>Error:</strong> {error}
          </div>
        )}
        <div className="input-area">
          <textarea
            ref={inputRef}
            className="message-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about company policies, benefits, time off…"
            rows={1}
            disabled={isLoading}
            aria-label="Message input"
          />
          <button
            className="send-btn"
            onClick={sendMessage}
            disabled={isLoading || !input.trim()}
            aria-label="Send message"
          >
            <SendIcon />
          </button>
        </div>
        <p className="disclaimer">
          ⚠ Answers are AI-generated based on current policy documentation.
          Please confirm important matters with HR directly.
        </p>
      </footer>
    </div>
  );
}
