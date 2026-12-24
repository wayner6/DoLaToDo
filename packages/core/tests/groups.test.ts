import { describe, expect, it } from "vitest";
import {
  UNGROUPED_SECTION_KEY,
  createDB,
  createTodoStore,
  listSections,
  mergeDB,
  moveGroupId,
  moveList,
} from "@macrohard-todo/core";
import type {
  DB,
  PlatformAdapter,
  TaskGroup,
  TaskList,
} from "@macrohard-todo/core";

const now = 1_700_000_000_000;

function createMemoryAdapter(initial: DB | null = null): PlatformAdapter {
  const kv = new Map<string, string>();
  return {
    loadDb: async () => ({ db: initial, path: "memory://todo-data.json" }),
    saveDb: async () => {},
    exportData: async () => {},
    importData: async () => "{}",
    attachmentAdd: async () => {
      throw new Error("not implemented");
    },
    attachmentRead: async () => "",
    attachmentSave: async () => {},
    attachmentExists: async () => false,
    attachmentDelete: async () => {},
    attachmentReveal: async () => {},
    secretSet: async () => {},
    secretGet: async () => null,
    secretDelete: async () => {},
    cryptoEncrypt: async (_p, plain) => plain,
    cryptoDecrypt: async (_p, payload) => payload,
    webdavTest: async () => ({ status: 207 }),
    webdavDownload: async () => null,
    webdavUpload: async () => ({ status: 201, precondition: false }),
    webdavMkcol: async () => ({ status: 201 }),
    webdavUploadBinary: async () => ({ status: 201 }),
    webdavDownloadBinary: async () => null,
    kvGet: (k) => kv.get(k) ?? null,
    kvSet: (k, v) => {
      kv.set(k, v);
    },
    kvGetSync: (k) => kv.get(k) ?? null,
  };
}

function list(id: string, order: number, groupId?: string): TaskList {
  return {
    id,
    name: id,
    order,
    groupId,
    createdAt: now,
    updatedAt: now,
    updatedBy: "A",
  };
}

function group(id: string, order: number): TaskGroup {
  return {
    id,
    name: id,
    order,
    createdAt: now,
    updatedAt: now,
    updatedBy: "A",
  };
}

describe("listSections", () => {
  it("未分组列表在前，其后按分组顺序排列", () => {
    const sections = listSections(
      [list("l1", 0), list("l2", 1, "g1"), list("l3", 2, "g2"), list("l4", 3, "g2")],
      [group("g1", 0), group("g2", 1)],
    );
    expect(sections.map((s) => s.key)).toEqual([
      UNGROUPED_SECTION_KEY,
      "g1",
      "g2",
    ]);
    expect(sections.map((s) => s.ids)).toEqual([["l1"], ["l2"], ["l3", "l4"]]);
  });

  it("指向已删除或未知分组的列表回到未分组", () => {
    const sections = listSections([list("l1", 0, "missing")], []);
    expect(sections[0].ids).toEqual(["l1"]);
    expect(sections[0].groupId).toBeUndefined();
  });

  it("空分组仍然生成可投放的区块", () => {
    const sections = listSections([list("l1", 0)], [group("g1", 0)]);
    expect(sections.find((s) => s.key === "g1")?.ids).toEqual([]);
  });
});

describe("moveList", () => {
  const base = () =>
    listSections(
      [list("a", 0), list("b", 1), list("c", 2, "g1"), list("d", 3, "g2")],
      [group("g1", 0), group("g2", 1)],
    );

  it("拖到其他分组的列表上时插入到该位置", () => {
    const next = moveList(base(), "a", "d")!;
    expect(next.find((s) => s.key === UNGROUPED_SECTION_KEY)?.ids).toEqual(["b"]);
    expect(next.find((s) => s.key === "g2")?.ids).toEqual(["a", "d"]);
  });

  it("拖到分组标题上时追加到分组末尾", () => {
    const next = moveList(base(), "b", "group:g1")!;
    expect(next.find((s) => s.key === UNGROUPED_SECTION_KEY)?.ids).toEqual([
      "a",
    ]);
    expect(next.find((s) => s.key === "g1")?.ids).toEqual(["c", "b"]);
  });

  it("拖回未分组区域", () => {
    const next = moveList(base(), "c", "group:ungrouped")!;
    expect(next.find((s) => s.key === UNGROUPED_SECTION_KEY)?.ids).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(next.find((s) => s.key === "g1")?.ids).toEqual([]);
  });

  it("同一分组内拖动与 arrayMove 语义一致", () => {
    const sections = listSections(
      [list("a", 0), list("b", 1), list("c", 2)],
      [],
    );
    expect(moveList(sections, "a", "c")![0].ids).toEqual(["b", "c", "a"]);
    expect(moveList(sections, "c", "a")![0].ids).toEqual(["c", "a", "b"]);
  });

  it("找不到目标时返回 null", () => {
    expect(moveList(base(), "a", "nope")).toBeNull();
    expect(moveList(base(), "nope", "a")).toBeNull();
    expect(moveList(base(), "a", "group:missing")).toBeNull();
  });

  it("不修改传入的区块数据", () => {
    const sections = base();
    moveList(sections, "a", "group:g2");
    expect(sections[0].ids).toEqual(["a", "b"]);
  });
});

describe("moveGroupId", () => {
  const ids = ["g1", "g2", "g3"];

  it("把分组向上移动", () => {
    expect(moveGroupId(ids, "g3", "g1")).toEqual(["g3", "g1", "g2"]);
  });

  it("把分组向下移动", () => {
    expect(moveGroupId(ids, "g1", "g3")).toEqual(["g2", "g3", "g1"]);
  });

  it("同一分组或缺失 id 时返回 null", () => {
    expect(moveGroupId(ids, "g1", "g1")).toBeNull();
    expect(moveGroupId(ids, "g1", "missing")).toBeNull();
    expect(moveGroupId(ids, "missing", "g1")).toBeNull();
  });

  it("不修改传入的数组", () => {
    const original = [...ids];
    moveGroupId(ids, "g1", "g2");
    expect(ids).toEqual(original);
  });
});

describe("reorderGroups", () => {
  it("按给定顺序写入连续 order 并 touch 更新时间", async () => {
    const db = createDB("dev_reorder");
    db.groups = [
      { ...group("g1", 0), updatedAt: 1, updatedBy: "old" },
      { ...group("g2", 1), updatedAt: 1, updatedBy: "old" },
      { ...group("g3", 2), updatedAt: 1, updatedBy: "old" },
    ];
    const store = createTodoStore(createMemoryAdapter(db));
    await store.getState().init();

    store.getState().reorderGroups(["g3", "g1", "g2"]);

    const groups = store.getState().db.groups;
    const byId = (id: string) => groups.find((g) => g.id === id)!;
    expect(byId("g3").order).toBe(0);
    expect(byId("g1").order).toBe(1);
    expect(byId("g2").order).toBe(2);
    for (const g of groups) {
      expect(g.orderUpdatedBy).toBe("dev_reorder");
      expect(g.orderUpdatedAt).toBeGreaterThan(1);
      expect(g.updatedBy).toBe("old");
      expect(g.updatedAt).toBe(1);
    }
  });

  it("忽略未知 id，未列出的分组保持原 order", async () => {
    const db = createDB("dev_reorder");
    db.groups = [group("g1", 5), group("g2", 6)];
    const store = createTodoStore(createMemoryAdapter(db));
    await store.getState().init();

    store.getState().reorderGroups(["g2", "missing"]);

    const groups = store.getState().db.groups;
    expect(groups.find((g) => g.id === "g2")?.order).toBe(0);
    expect(groups.find((g) => g.id === "g1")?.order).toBe(5);
  });
});

describe("group order sync", () => {
  it("合并后采用 updatedAt 较新的分组 order", () => {
    const local = createDB("A");
    local.groups = [
      { ...group("g1", 1), updatedAt: 10, updatedBy: "A" },
      { ...group("g2", 0), updatedAt: 10, updatedBy: "A" },
    ];
    const remote = createDB("B");
    remote.groups = [
      { ...group("g1", 0), updatedAt: 5, updatedBy: "B" },
      { ...group("g2", 1), updatedAt: 5, updatedBy: "B" },
    ];

    const { db } = mergeDB(local, remote);
    expect(db.groups.map((g) => g.id)).toEqual(["g2", "g1"]);
    expect(db.groups.map((g) => g.order)).toEqual([0, 1]);
  });
});
