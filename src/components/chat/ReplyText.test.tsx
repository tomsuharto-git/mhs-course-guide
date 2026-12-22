// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReplyText } from "./ReplyText";

const show = (text: string) => render(<ReplyText text={text} />).container;

describe("ReplyText", () => {
  it("shows headings, bold and lists without their symbols", () => {
    const el = show("# Credits\n\n**122 credits** in all\n\n---\n- Grade 9: **Health 9**\n1. First");
    expect(el.textContent).toBe("Credits122 credits in all•Grade 9: Health 91.First");
    expect([...el.querySelectorAll("strong")].map((b) => b.textContent)).toEqual(["122 credits", "Health 9"]);
  });

  it("shows italics, and leaves a lone asterisk alone", () => {
    const el = show("choose *which* PE, 5 * 3");
    expect(el.querySelector("em")?.textContent).toBe("which");
    expect(el.textContent).toBe("choose which PE, 5 * 3");
  });

  it("hides markers that are still arriving", () => {
    expect(show("You need **122 cre").textContent).toBe("You need 122 cre");
    expect(show("Classes:\n-").textContent).toBe("Classes:");
  });

  it("shows HTML as plain text", () => {
    const el = show("<img src=x onerror=alert(1)>");
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});
