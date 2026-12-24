// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen } from "@testing-library/react";
import { beforeAll, expect, it } from "vitest";
import { Said } from "./Said";

// It comes later in the app, too. Loading it can take longer than a test waits for what it shows.
beforeAll(() => import("../ui/Prose"), 20_000);

it("shows how something is said, without a word of the markup", async () => {
  const { container } = render(<Said text={"[teasing] Well, **you** came. <whisper>At last.</whisper> See [1]."} />);
  expect(await screen.findByRole("img", { name: "teasing" })).toHaveTextContent("😏");
  expect(screen.getByText("At last.")).toHaveClass("teal-whisper");
  expect(container).toHaveTextContent("Well, you came. At last. See [1].");
});

it("waits for the rest of a tag while the answer comes", async () => {
  const { container, rerender } = render(<Said coming text="Oh, you [lau" />);
  await screen.findByText("Oh, you");
  rerender(<Said coming text="Oh, you [laugh]" />);
  expect(await screen.findByRole("img", { name: "laugh" })).toBeInTheDocument();
  expect(container).not.toHaveTextContent("[");
});
