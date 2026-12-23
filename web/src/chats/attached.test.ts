// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { mostBytes, readFiles, withFiles } from "./attached";

const file = (name: string, ...parts: BlobPart[]) => new File(parts, name);

describe("what is given along", () => {
  it("stands before the words, in a block that none of its lines can end", () => {
    expect(withFiles("What is this?", [{ name: "a.md", text: "Hi" }, { name: "b.md", text: "````\nx\n````" }])).toBe("Attachment: a.md\n```\nHi\n```\n\nAttachment: b.md\n`````\n````\nx\n````\n`````\n\nWhat is this?");
    expect(withFiles("Only words", [])).toBe("Only words");
    expect(withFiles("", [{ name: "a.md", text: "Hi" }])).toBe("Attachment: a.md\n```\nHi\n```");
  });

  it("is taken if it is text, whatever it is called", async () => {
    const before = [{ name: "first", text: "1" }];
    const { files, refused } = await readFiles([file("Makefile", "all:\n\techo “hi”"), file("photo.txt", new Uint8Array([137, 80, 78, 71, 0, 1])), file("old.txt", new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65])), new File(["GIF"], "x.gif", { type: "image/gif" }), new File(["<svg/>"], "x.svg", { type: "image/svg+xml" })], before);
    expect(files.map((f) => f.name)).toEqual(["first", "Makefile", "x.svg"]);
    expect(files[1]!.text).toBe("all:\n\techo “hi”");
    expect(refused).toEqual([{ name: "photo.txt", why: "kind" }, { name: "old.txt", why: "kind" }, { name: "x.gif", why: "kind" }]);
    expect(before).toHaveLength(1);
  });

  it("has room for so much, all together and as it is kept", async () => {
    const half = "x".repeat(mostBytes / 2);
    const { files, refused } = await readFiles([file("a", half), file("b", half), file("c", "small"), file("d", "\n".repeat(mostBytes * 0.4))], []);
    expect(files.map((f) => f.name)).toEqual(["a", "c"]);
    expect(refused.map((r) => r.why)).toEqual(["size", "size"]);
  });
});
