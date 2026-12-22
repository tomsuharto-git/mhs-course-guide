import type { UIMessage } from "ai";

// Limits for the public chat endpoint. Every reply costs money and there is no sign-in.
export const MAX_MESSAGES = 20;
export const MAX_CHARS_PER_MESSAGE = 1000;
/** Replies the visitor sends back as history can be longer than what they may type. */
export const MAX_CHARS_PER_REPLY = 8000;
export const MAX_REQUESTS = 15;
export const WINDOW_MS = 10 * 60 * 1000;

/**
 * Text-only messages from the request body, or null if it isn't a chat request we accept.
 * Only user and assistant text gets through: a visitor can't send system messages or files.
 */
export function readMessages(body: unknown): Omit<UIMessage, "id">[] | null {
  const raw = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const messages: Omit<UIMessage, "id">[] = [];
  // Long chats keep their newest messages rather than failing.
  for (const m of raw.slice(-MAX_MESSAGES)) {
    const role = m?.role;
    if ((role !== "user" && role !== "assistant") || !Array.isArray(m.parts)) return null;
    const text = m.parts
      .filter((p: unknown): p is { type: "text"; text: string } => {
        const part = p as { type?: unknown; text?: unknown } | null;
        return part?.type === "text" && typeof part.text === "string";
      })
      .map((p: { text: string }) => p.text)
      .join("");
    if (text.length > (role === "user" ? MAX_CHARS_PER_MESSAGE : MAX_CHARS_PER_REPLY)) return null;
    // A reply that failed half way can be empty; the model refuses empty messages.
    if (text.trim()) messages.push({ role, parts: [{ type: "text", text }] });
  }
  while (messages[0]?.role === "assistant") messages.shift();
  return messages.at(-1)?.role === "user" ? messages : null;
}

const hits = new Map<string, number[]>();

/**
 * True when this visitor has asked too often.
 * TODO(security): counted per server instance, in memory, so it slows a script down but
 * isn't a hard cap. A Vercel firewall rule or an Anthropic spend limit is the hard cap.
 */
export function tooMany(visitor: string, now = Date.now()): boolean {
  if (hits.size > 5000) {
    for (const [key, times] of hits) if (now - times[times.length - 1] >= WINDOW_MS) hits.delete(key);
  }
  const recent = (hits.get(visitor) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) {
    hits.set(visitor, recent);
    return true;
  }
  recent.push(now);
  hits.set(visitor, recent);
  return false;
}
