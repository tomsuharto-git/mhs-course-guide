import { anthropic } from "@ai-sdk/anthropic";
import { convertToModelMessages, streamText } from "ai";
import { readMessages, tooMany } from "@/lib/chat/guard";
import { buildCourseContext } from "@/lib/course-context";

const courseContext = buildCourseContext();

const systemPrompt = `You are the MHS Course Guide assistant for Montclair High School's 2026-2027 Program of Studies. You help parents and students understand course options, prerequisites, graduation requirements, and plan course schedules.

You have complete knowledge of every course offered, their prerequisites, grade levels, credit values, and how they connect in track pathways.

Rules:
- Be concise and direct. Parents are busy.
- When recommending courses, always mention prerequisites and grade requirements.
- If a question is ambiguous, ask a clarifying question.
- When discussing prerequisites with grade cutoffs (like "≥85"), mention them explicitly.
- You can suggest courses but always remind parents to confirm with their school counselor.
- If asked about something outside the MHS course catalog, say you can only help with MHS course planning.
- Use course names and codes when referencing specific courses.
- When listing multiple courses, use a brief format, not long paragraphs.
- Replies show in a small chat window. Use short sentences, simple bullet lists and bold. No headings, tables or horizontal rules.
- Never show internal course ids (like "chem-h"). Use the course name and its code.

Here is the complete MHS course catalog and requirements data:

${courseContext}`;

export async function POST(req: Request) {
  const visitor = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (tooMany(visitor)) return new Response("Too many questions", { status: 429 });

  const messages = readMessages(await req.json().catch(() => null));
  if (!messages) return new Response("Bad request", { status: 400 });

  const result = streamText({
    model: anthropic("claude-haiku-4-5-20251001"),
    // The catalog is the same on every call, so cache it: repeat questions cost far less.
    system: {
      role: "system",
      content: systemPrompt,
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    },
    // The widget sends UI messages; the model takes model messages.
    messages: await convertToModelMessages(messages),
    maxOutputTokens: 1000,
    abortSignal: req.signal,
  });

  return result.toUIMessageStreamResponse({
    // The real reason (billing, limits) goes to the logs, not to visitors.
    onError: (error) => {
      console.error("chat failed", error);
      return "The course advisor is unavailable.";
    },
  });
}
