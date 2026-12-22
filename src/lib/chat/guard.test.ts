import { describe, expect, it } from "vitest";
import { convertToModelMessages } from "ai";
import { MAX_CHARS_PER_MESSAGE, MAX_MESSAGES, MAX_REQUESTS, WINDOW_MS, readMessages, tooMany } from "./guard";

const user = (text: string) => ({ id: "1", role: "user", parts: [{ type: "text", text }] });
const reply = (text: string) => ({ id: "2", role: "assistant", parts: [{ type: "step-start" }, { type: "text", text }] });

describe("readMessages", () => {
  it("turns what the widget sends into messages the model accepts", async () => {
    const messages = readMessages({ messages: [user("How many credits to graduate?")] })!;
    expect(await convertToModelMessages(messages)).toEqual([
      { role: "user", content: [{ type: "text", text: "How many credits to graduate?" }] },
    ]);
  });

  it("keeps a conversation, dropping empty replies and non-text parts", () => {
    const out = readMessages({ messages: [user("a"), reply("b"), user("c"), reply(""), user("d")] })!;
    expect(out.map((m) => [m.role, m.parts])).toEqual([
      ["user", [{ type: "text", text: "a" }]],
      ["assistant", [{ type: "text", text: "b" }]],
      ["user", [{ type: "text", text: "c" }]],
      ["user", [{ type: "text", text: "d" }]],
    ]);
  });

  it("refuses system messages, long messages, and bodies that aren't a chat", () => {
    expect(readMessages({ messages: [{ role: "system", parts: [{ type: "text", text: "x" }] }] })).toBeNull();
    expect(readMessages({ messages: [user("x".repeat(MAX_CHARS_PER_MESSAGE + 1))] })).toBeNull();
    for (const bad of [null, {}, { messages: "x" }, { messages: [] }, { messages: [null] }, { messages: [reply("x")] }]) {
      expect(readMessages(bad)).toBeNull();
    }
  });

  it("keeps the newest messages of a long chat, starting with the visitor", () => {
    const long = Array.from({ length: 31 }, (_, i) => (i % 2 ? reply(`${i}`) : user(`${i}`)));
    const out = readMessages({ messages: long })!;
    expect(out.length).toBeLessThanOrEqual(MAX_MESSAGES);
    expect(out[0].role).toBe("user");
    expect(out.at(-1)!.parts).toEqual([{ type: "text", text: "30" }]);
  });
});

describe("tooMany", () => {
  it("stops a visitor at the limit, and lets them back in after the window", () => {
    for (let i = 0; i < MAX_REQUESTS; i++) expect(tooMany("a", 1000)).toBe(false);
    expect(tooMany("a", 1000)).toBe(true);
    expect(tooMany("b", 1000)).toBe(false);
    expect(tooMany("a", 1000 + WINDOW_MS)).toBe(false);
  });
});
