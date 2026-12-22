"use client";

import { useChat } from "@ai-sdk/react";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import { ReplyText } from "./ReplyText";

const SUGGESTIONS = [
  "What AP courses can an 11th grader take?",
  "What are the prereqs for AP Calculus?",
  "How many credits to graduate?",
  "What science options for 10th grade?",
];

// On phones the round button sits on top of these pages' own controls (Next, grade boxes).
const HIDE_ON_PHONES = ["/planner", "/grades", "/account", "/invite"];

export function ChatWidget() {
  const pathname = usePathname();
  const hideOnPhones = HIDE_ON_PHONES.some((p) => pathname?.startsWith(p));
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const { messages, sendMessage, regenerate, status, error } = useChat();
  const isLoading = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, error]);

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
    }
  }, [open]);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;
    setInput("");
    sendMessage({ text: trimmed });
  }

  return (
    <>
      {/* Floating button */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className={`${hideOnPhones ? "hidden lg:flex" : "flex"} print:hidden fixed bottom-5 right-5 z-40 w-12 h-12 bg-mountie-blue text-white rounded-full shadow-lg hover:bg-mountie-dark transition items-center justify-center`}
          aria-label="Open course advisor chat"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </button>
      )}

      {/* Chat panel */}
      {open && (
        <div className="fixed bottom-5 right-5 z-50 print:hidden w-[calc(100vw-2.5rem)] max-w-[400px] h-[520px] max-h-[calc(100dvh-5rem)] bg-white border border-border rounded-lg shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-mountie-blue text-white">
            <div>
              <p className="text-[15px] font-semibold">Course Advisor</p>
              <p className="text-[13px] text-blue-200">Ask about courses, prereqs, requirements</p>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="p-1 hover:bg-white/10 rounded transition"
              aria-label="Close chat"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {messages.length === 0 && (
              <div className="space-y-3">
                <p className="text-[13px] text-text-muted">
                  Ask me anything about MHS courses, prerequisites, graduation requirements, or course planning.
                </p>
                <div className="space-y-1.5">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => submit(s)}
                      className="block w-full text-left text-[13px] px-3 py-2 bg-warm-gray rounded-md text-text hover:bg-border transition"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={`text-[15px] ${
                  m.role === "user"
                    ? "ml-8 bg-mountie-blue text-white rounded-lg rounded-br-sm px-3 py-2"
                    : "mr-4 bg-warm-gray text-text rounded-lg rounded-bl-sm px-3 py-2"
                }`}
              >
                <div className={`${m.role === "user" ? "whitespace-pre-wrap " : ""}text-[13px] leading-relaxed`}>
                  {m.parts?.map((part, i) =>
                    part.type !== "text" ? null : m.role === "user" ? (
                      <span key={i}>{part.text}</span>
                    ) : (
                      <ReplyText key={i} text={part.text} />
                    )
                  )}
                </div>
              </div>
            ))}
            {isLoading && messages[messages.length - 1]?.role === "user" && (
              <div className="mr-4 bg-warm-gray rounded-lg rounded-bl-sm px-3 py-2">
                <div className="flex gap-1">
                  <span className="w-1.5 h-1.5 bg-text-muted rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="w-1.5 h-1.5 bg-text-muted rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="w-1.5 h-1.5 bg-text-muted rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            )}
            {error && (
              <div role="alert" className="mr-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
                Couldn&apos;t get an answer. If you&apos;ve asked a lot of questions, wait a few minutes.{" "}
                <button type="button" onClick={() => void regenerate()} className="font-medium underline">
                  Try again
                </button>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(input);
            }}
            className="border-t border-border px-3 py-2 flex gap-2"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about courses..."
              aria-label="Your question"
              name="question"
              maxLength={1000}
              className="flex-1 text-[15px] px-3 py-2 border border-border rounded-lg bg-white focus:outline-none focus:border-mountie-blue"
              disabled={isLoading}
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              aria-label="Send"
              className="px-3 py-2 bg-mountie-blue text-white rounded-lg text-[15px] font-medium disabled:opacity-40 hover:bg-mountie-dark transition"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        </div>
      )}
    </>
  );
}
