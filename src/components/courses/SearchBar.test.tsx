// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SearchBar } from "./SearchBar";

afterEach(cleanup);
const box = () => screen.getByLabelText("Search courses") as HTMLInputElement;

it("keeps what was typed while the URL catches up", () => {
  const onChange = vi.fn();
  const { rerender } = render(<SearchBar value="" onChange={onChange} />);
  fireEvent.focus(box());
  fireEvent.change(box(), { target: { value: "ch" } });
  fireEvent.change(box(), { target: { value: "chem" } });
  rerender(<SearchBar value="ch" onChange={onChange} />); // the URL is still at "ch"
  expect(box().value).toBe("chem");
  expect(onChange).toHaveBeenLastCalledWith("chem");
});

it("follows the URL when it changes from outside the box", () => {
  const { rerender } = render(<SearchBar value="chem" onChange={() => {}} />);
  rerender(<SearchBar value="" onChange={() => {}} />);
  expect(box().value).toBe("");
});
