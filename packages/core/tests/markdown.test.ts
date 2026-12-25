import { describe, expect, it } from "vitest";
import {
  parseInline,
  parseMarkdown,
  sanitizeMarkdownUrl,
  toggleMarkdownCheckbox,
} from "../src";

describe("Markdown safe AST parser & checklist helper (#8)", () => {
  it("sanitizes URLs with strict scheme allow-list (blocks XSS protocols)", () => {
    expect(sanitizeMarkdownUrl("https://github.com/wayner6/DoLaToDo")).toBe(
      "https://github.com/wayner6/DoLaToDo",
    );
    expect(sanitizeMarkdownUrl("http://example.com/a?b=1")).toBe(
      "http://example.com/a?b=1",
    );
    expect(sanitizeMarkdownUrl("mailto:test@example.com")).toBe(
      "mailto:test@example.com",
    );

    expect(sanitizeMarkdownUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeMarkdownUrl("  JAVASCRIPT:alert(1)  ")).toBeNull();
    expect(sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeMarkdownUrl("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeMarkdownUrl("file:///etc/passwd")).toBeNull();
    expect(sanitizeMarkdownUrl("https://evil.com\njavascript:alert(1)")).toBeNull();
    expect(sanitizeMarkdownUrl("")).toBeNull();
  });

  it("parses inline bold, italic, strike, code, safe links, bare URLs, and degrades unsafe links/HTML to plain text", () => {
    expect(
      parseInline(
        "Hello **bold** *italic* ~~gone~~ `code` [docs](https://example.com) and https://example.org/path.",
      ),
    ).toEqual([
      { type: "text", text: "Hello " },
      { type: "bold", children: [{ type: "text", text: "bold" }] },
      { type: "text", text: " " },
      { type: "italic", children: [{ type: "text", text: "italic" }] },
      { type: "text", text: " " },
      { type: "strike", children: [{ type: "text", text: "gone" }] },
      { type: "text", text: " " },
      { type: "code", text: "code" },
      { type: "text", text: " " },
      { type: "link", label: "docs", href: "https://example.com" },
      { type: "text", text: " and " },
      { type: "link", label: "https://example.org/path", href: "https://example.org/path" },
      { type: "text", text: "." },
    ]);

    // XSS payload & raw HTML stay inert text nodes
    expect(
      parseInline(`<script>alert(1)</script> [click](javascript:alert(1))`),
    ).toEqual([
      { type: "text", text: `<script>alert(1)</script> click` },
    ]);

    // Balanced parentheses in Wikipedia-style bare URLs and Markdown links stay intact
    expect(parseInline("(see https://en.wikipedia.org/wiki/Markdown_(lang))")).toEqual([
      { type: "text", text: "(see " },
      {
        type: "link",
        label: "https://en.wikipedia.org/wiki/Markdown_(lang)",
        href: "https://en.wikipedia.org/wiki/Markdown_(lang)",
      },
      { type: "text", text: ")" },
    ]);
    expect(parseInline("[MD](https://en.wikipedia.org/wiki/Markdown_(lang))")).toEqual([
      {
        type: "link",
        label: "MD",
        href: "https://en.wikipedia.org/wiki/Markdown_(lang)",
      },
    ]);
  });

  it("parses block headings, paragraphs, blockquotes, lists, checklists, fenced code blocks, and horizontal rules", () => {
    const md = [
      "# Meeting Notes",
      "## Decisions",
      "### Details",
      "",
      "Line 1",
      "Line 2 with **emphasis**",
      "",
      "> Quote line 1",
      "> Quote line 2",
      "",
      "- [ ] First todo",
      "- [x] Done todo",
      "- Plain bullet",
      "",
      "1. Step one",
      "2. Step two",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "---",
    ].join("\n");

    const blocks = parseMarkdown(md);
    expect(blocks).toEqual([
      { type: "heading", level: 1, inlines: [{ type: "text", text: "Meeting Notes" }] },
      { type: "heading", level: 2, inlines: [{ type: "text", text: "Decisions" }] },
      { type: "heading", level: 3, inlines: [{ type: "text", text: "Details" }] },
      {
        type: "paragraph",
        inlines: [
          { type: "text", text: "Line 1\nLine 2 with " },
          { type: "bold", children: [{ type: "text", text: "emphasis" }] },
        ],
      },
      {
        type: "blockquote",
        inlines: [{ type: "text", text: "Quote line 1\nQuote line 2" }],
      },
      {
        type: "list",
        ordered: false,
        items: [
          { checked: false, inlines: [{ type: "text", text: "First todo" }], lineIndex: 10 },
          { checked: true, inlines: [{ type: "text", text: "Done todo" }], lineIndex: 11 },
          { inlines: [{ type: "text", text: "Plain bullet" }], lineIndex: 12 },
        ],
      },
      {
        type: "list",
        ordered: true,
        items: [
          { inlines: [{ type: "text", text: "Step one" }], lineIndex: 14 },
          { inlines: [{ type: "text", text: "Step two" }], lineIndex: 15 },
        ],
      },
      { type: "code_block", lang: "ts", code: "const x = 1;" },
      { type: "hr" },
    ]);
  });

  it("toggles checklist items in place while preserving LF and CRLF line endings", () => {
    const lf = "# List\n- [ ] A\n- [x] B";
    expect(toggleMarkdownCheckbox(lf, 1)).toBe("# List\n- [x] A\n- [x] B");
    expect(toggleMarkdownCheckbox(lf, 2)).toBe("# List\n- [ ] A\n- [ ] B");
    // Non-checklist line or out-of-range index returns unchanged
    expect(toggleMarkdownCheckbox(lf, 0)).toBe(lf);
    expect(toggleMarkdownCheckbox(lf, 99)).toBe(lf);

    const crlf = "- [ ] First\r\n- [X] Second";
    expect(toggleMarkdownCheckbox(crlf, 0)).toBe("- [x] First\r\n- [X] Second");
    expect(toggleMarkdownCheckbox(crlf, 1)).toBe("- [ ] First\r\n- [ ] Second");
  });
});
