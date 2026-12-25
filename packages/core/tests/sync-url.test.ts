import { describe, expect, it } from "vitest";
import { resolveDataUrl, resolveTestUrl } from "@dolatodo/core";

describe("WebDAV URL resolution", () => {
  it("resolveDataUrl appends DoLaToDo/data.json for folders and preserves .json paths", () => {
    expect(resolveDataUrl("https://dav.jianguoyun.com/dav/todo")).toBe(
      "https://dav.jianguoyun.com/dav/todo/DoLaToDo/data.json",
    );
    expect(resolveDataUrl("https://dav.jianguoyun.com/dav/todo/")).toBe(
      "https://dav.jianguoyun.com/dav/todo/DoLaToDo/data.json",
    );
    expect(
      resolveDataUrl("https://dav.jianguoyun.com/dav/todo/custom.json"),
    ).toBe("https://dav.jianguoyun.com/dav/todo/custom.json");
  });

  it("resolveTestUrl targets the configured folder (or parent of .json) to avoid 409 on missing subfolder", () => {
    expect(resolveTestUrl("https://dav.jianguoyun.com/dav/todo")).toBe(
      "https://dav.jianguoyun.com/dav/todo/",
    );
    expect(resolveTestUrl("https://dav.jianguoyun.com/dav/todo/")).toBe(
      "https://dav.jianguoyun.com/dav/todo/",
    );
    expect(
      resolveTestUrl("https://dav.jianguoyun.com/dav/todo/custom.json"),
    ).toBe("https://dav.jianguoyun.com/dav/todo/");
  });
});
