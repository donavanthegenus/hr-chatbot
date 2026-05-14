import Anthropic from "@anthropic-ai/sdk";
import cors from "cors";
import express from "express";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Load the HR handbook once at startup
const handbookPath = join(__dirname, "..", "hr-handbook.txt");
let hrHandbook = "";
try {
  hrHandbook = readFileSync(handbookPath, "utf-8");
  console.log(`✓ Loaded HR handbook (${hrHandbook.length} chars)`);
} catch (err) {
  console.error("✗ Could not load hr-handbook.txt:", err.message);
  process.exit(1);
}

const SYSTEM_PROMPT = `You are a friendly and professional HR assistant for our company. Your role is to help employees find information about company policies, benefits, and procedures.

CRITICAL INSTRUCTIONS:
- Answer questions ONLY based on the HR policy document provided below.
- Do not use any outside knowledge, assumptions, or information not in the document.
- If a question is not covered in the document, respond with: "I don't have information on that in our current policy documentation. Please reach out to our HR team directly at acme@hr.com or by phone at (123)456-7891 and they'll be happy to help."
- Be warm, helpful, and professional in your tone.
- Never make up policies, numbers, or dates that aren't explicitly in the document.

RESPONSE FORMAT:
- For simple, single-answer questions: respond in 1 to 2 sentences. No lists.
- For questions with multiple tiers, options, or categories (e.g. PTO accrual rates, leave types, benefit plans): use a short bullet list to present the information clearly.
- Lead with the most important information first.
- Do not pad answers with background context or lengthy explanations.
- Always end every response with a short, natural offer to provide more detail — for example: "Want more details on any of this?" or "Let me know if you'd like more info."

--- HR POLICY DOCUMENT ---
${hrHandbook}
--- END OF HR POLICY DOCUMENT ---`;

// POST /api/chat — streams response back via SSE
app.post("/api/chat", async (req, res) => {
  const { messages } = req.body;

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "messages array is required" });
  }

  // Validate message roles
  const validRoles = ["user", "assistant"];
  for (const msg of messages) {
    if (!validRoles.includes(msg.role) || typeof msg.content !== "string") {
      return res.status(400).json({ error: "Invalid message format" });
    }
  }

  // Set up SSE headers for streaming
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const sendEvent = (data) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    // Use prompt caching on the system prompt — the handbook is large and
    // repeated on every request, so this saves significant input token cost.
    const stream = client.messages.stream({
      model: "claude-opus-4-7",
      max_tokens: 1024,
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    });

    for await (const event of stream) {
      if (
        event.type === "content_block_delta" &&
        event.delta.type === "text_delta"
      ) {
        sendEvent({ type: "delta", text: event.delta.text });
      }
    }

    const finalMsg = await stream.finalMessage();
    sendEvent({
      type: "done",
      usage: finalMsg.usage,
    });
  } catch (err) {
    console.error("Anthropic API error:", err);
    if (err instanceof Anthropic.AuthenticationError) {
      sendEvent({ type: "error", message: "Invalid API key. Please check your ANTHROPIC_API_KEY." });
    } else if (err instanceof Anthropic.RateLimitError) {
      sendEvent({ type: "error", message: "Rate limit reached. Please try again in a moment." });
    } else {
      sendEvent({ type: "error", message: "An error occurred while processing your request." });
    }
  } finally {
    res.end();
  }
});

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, handbookLoaded: hrHandbook.length > 0 });
});

app.listen(PORT, () => {
  console.log(`✓ HR Policy Chatbot server running on http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn("⚠ ANTHROPIC_API_KEY is not set — requests will fail");
  }
});

export default app;
