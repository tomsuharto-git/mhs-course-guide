import type { ReactNode } from "react";

/** **bold** and *italic*. An unclosed ** (a reply still streaming in) is dropped rather than shown. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s](?:[^*]*[^*\s])?\*)/).map((piece, i) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(piece);
    if (bold) return <strong key={i}>{bold[1]}</strong>;
    const italic = /^\*([^*]+)\*$/.exec(piece);
    if (italic) return <em key={i}>{italic[1]}</em>;
    return piece.replaceAll("**", "");
  });
}

/** The few kinds of formatting the advisor uses: bold, headings and lists. Never raw HTML. */
export function ReplyText({ text }: { text: string }) {
  return (
    <div className="space-y-1.5">
      {text.split("\n").map((line, i) => {
        const trimmed = line.trim();
        // Blank lines, rules (---), and a marker whose text hasn't arrived yet.
        if (!trimmed || /^([-*_]\s*){3,}$/.test(trimmed) || /^([-*•]|#{1,6})$/.test(trimmed)) return null;

        const heading = /^#{1,6}\s+(.*)$/.exec(trimmed);
        if (heading) {
          return (
            <p key={i} className="pt-1 font-semibold">
              {heading[1].replaceAll("**", "")}
            </p>
          );
        }

        const item = /^([-*•]|\d+[.)])\s+(.*)$/.exec(trimmed);
        if (item) {
          return (
            <div key={i} className={`flex gap-1.5 ${/^\s{2,}/.test(line) ? "pl-4" : ""}`}>
              <span className="shrink-0">{/\d/.test(item[1]) ? item[1] : "•"}</span>
              <span className="min-w-0">{inline(item[2])}</span>
            </div>
          );
        }

        return <p key={i}>{inline(trimmed)}</p>;
      })}
    </div>
  );
}
