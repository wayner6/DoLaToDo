import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/adapter/api", () => ({
  api: {
    saveDb: vi.fn().mockResolvedValue(undefined),
  },
}));

import { createDB } from "@dolatodo/core";
import { useStore } from "../src/store/useStore";

describe("toggleSection", () => {
  beforeEach(() => {
    useStore.setState({ db: createDB("dev") });
  });

  it("未记录时按视图默认状态切换，并按视图隔离", () => {
    // 优先级：已完成区默认折叠，首次切换展开（记录空数组）
    useStore.getState().toggleSection("smart:important", "completed");
    expect(useStore.getState().db.settings.collapsedSections).toEqual({
      "smart:important": [],
    });

    // 再切换折叠
    useStore.getState().toggleSection("smart:important", "completed");
    expect(useStore.getState().db.settings.collapsedSections).toEqual({
      "smart:important": ["completed"],
    });

    // 分组视图默认展开，首次切换即折叠；其他视图不受影响
    useStore.getState().toggleSection("smart:all", "list:list_x");
    expect(useStore.getState().db.settings.collapsedSections).toEqual({
      "smart:important": ["completed"],
      "smart:all": ["list:list_x"],
    });
  });
});
