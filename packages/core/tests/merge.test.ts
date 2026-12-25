import { describe, expect, it } from "vitest";
import { mergeDB, fingerprint } from "@dolatodo/core";
import {
  DEFAULT_SETTINGS,
  type DB,
  type Task,
  type TaskGroup,
  type TaskList,
} from "@dolatodo/core";

const now = Date.now();

function task(over: Partial<Task>): Task {
  return {
    id: "t1",
    listId: "l1",
    title: "任务",
    completed: false,
    createdAt: now - 5000,
    updatedAt: now - 4000,
    updatedBy: "A",
    importance: "normal",
    myDay: null,
    steps: [],
    attachments: [],
    order: 0,
    ...over,
  };
}

function list(over: Partial<TaskList> = {}): TaskList {
  return {
    id: "l1",
    name: "任务",
    order: 0,
    createdAt: now - 5000,
    updatedAt: now - 5000,
    updatedBy: "A",
    ...over,
  };
}

function group(over: Partial<TaskGroup> = {}): TaskGroup {
  return {
    id: "g1",
    name: "工作",
    order: 0,
    createdAt: now - 5000,
    updatedAt: now - 4000,
    updatedBy: "A",
    ...over,
  };
}

function db(
  deviceId: string,
  tasks: Task[],
  over: Partial<DB> = {},
): DB {
  return {
    schemaVersion: 1,
    deviceId,
    lists: [list()],
    groups: [],
    tasks,
    shared: {},
    settings: { ...DEFAULT_SETTINGS },
    ...over,
  };
}

describe("mergeDB", () => {
  it("同一任务按 updatedAt 取较新者", () => {
    const local = db("A", [task({ title: "本地", updatedAt: now - 1000 })]);
    const remote = db("B", [task({ title: "远端", updatedAt: now, updatedBy: "B" })]);
    const { db: merged, changed } = mergeDB(local, remote);
    expect(merged.tasks[0].title).toBe("远端");
    expect(changed).toBe(true);
  });

  it("updatedAt 相同时按 deviceId 决胜", () => {
    const local = db("A", [task({ title: "本地", updatedAt: now })]);
    const remote = db("B", [task({ title: "远端", updatedAt: now, updatedBy: "B" })]);
    expect(mergeDB(local, remote).db.tasks[0].title).toBe("远端");
  });

  it("删除墓碑不会被旧数据复活", () => {
    const local = db("A", [task({ updatedAt: now - 1000 })]);
    const remote = db("B", [
      task({ updatedAt: now, updatedBy: "B", deletedAt: now }),
    ]);
    const merged = mergeDB(local, remote).db;
    expect(merged.tasks[0].deletedAt).toBeTruthy();
  });

  it("两端分别修改步骤时步骤会合并", () => {
    const local = db("A", [
      task({
        steps: [
          {
            id: "s1",
            title: "甲",
            completed: false,
            order: 0,
            updatedAt: now - 2000,
            updatedBy: "A",
          },
        ],
      }),
    ]);
    const remote = db("B", [
      task({
        steps: [
          {
            id: "s1",
            title: "甲",
            completed: true,
            order: 0,
            updatedAt: now - 1000,
            updatedBy: "B",
          },
          {
            id: "s2",
            title: "乙",
            completed: false,
            order: 1,
            updatedAt: now - 500,
            updatedBy: "B",
          },
        ],
      }),
    ]);
    const merged = mergeDB(local, remote).db;
    const steps = merged.tasks[0].steps;
    expect(steps).toHaveLength(2);
    expect(steps.find((s) => s.id === "s1")?.completed).toBe(true);
  });

  it("重复任务实例按 occurrenceKey 去重", () => {
    const local = db("A", [
      task({ id: "t1", occurrenceKey: "series:2026-11-24", updatedAt: now - 1000 }),
    ]);
    const remote = db("B", [
      task({
        id: "t2",
        occurrenceKey: "series:2026-11-24",
        updatedAt: now,
        updatedBy: "B",
      }),
    ]);
    const merged = mergeDB(local, remote).db;
    expect(merged.tasks).toHaveLength(1);
    expect(merged.tasks[0].id).toBe("t2");
  });

  it("同步设置按 key 合并，本地界面设置不被覆盖", () => {
    const local = db("A", []);
    local.shared = { theme: { value: "light", updatedAt: now, updatedBy: "A" } };
    local.settings.theme = "dark";
    const remote = db("B", []);
    remote.shared = { theme: { value: "light", updatedAt: now - 1000, updatedBy: "B" } };
    remote.settings.theme = "light";
    const merged = mergeDB(local, remote).db;
    expect(merged.settings.theme).toBe("dark");
    expect(merged.shared.theme.value).toBe("light");
  });

  it("指纹只与内容有关，与数组顺序无关", () => {
    const a = db("A", [task({ id: "t1" }), task({ id: "t2" })]);
    const b = db("A", [task({ id: "t2" }), task({ id: "t1" })]);
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it("分组按 updatedAt 取较新者", () => {
    const local = db("A", [], {
      groups: [group({ name: "旧名称", updatedAt: now - 1000 })],
    });
    const remote = db("B", [], {
      groups: [group({ name: "新名称", updatedAt: now, updatedBy: "B" })],
    });
    const merged = mergeDB(local, remote).db;
    expect(merged.groups[0].name).toBe("新名称");
  });

  it("分组删除墓碑不会被旧数据复活", () => {
    const local = db("A", [], { groups: [group()] });
    const remote = db("B", [], {
      groups: [group({ deletedAt: now, updatedAt: now, updatedBy: "B" })],
    });
    const merged = mergeDB(local, remote).db;
    expect(merged.groups[0].deletedAt).toBeTruthy();
  });

  it("过期的分组墓碑会被清理", () => {
    const old = now - 61 * 86400000;
    const local = db("A", [], {
      groups: [group({ deletedAt: old, updatedAt: old, updatedBy: "B" })],
    });
    const merged = mergeDB(local, db("B", [])).db;
    expect(merged.groups).toHaveLength(0);
  });

  it("列表的 groupId 随列表实体一起合并", () => {
    const local = db("A", [], {
      groups: [group()],
      lists: [list({ groupId: "g1", updatedAt: now, updatedBy: "A" })],
    });
    const remote = db("B", [], {
      lists: [list({ updatedAt: now - 1000, updatedBy: "B" })],
    });
    const merged = mergeDB(local, remote).db;
    expect(merged.lists[0].groupId).toBe("g1");
  });

  it("分组变化会反映在指纹中", () => {
    const a = db("A", [], { groups: [group({ name: "工作" })] });
    const b = db("A", [], { groups: [group({ name: "生活" })] });
    expect(fingerprint(a)).not.toBe(fingerprint(b));
  });

  it("附件按实体级 LWW 合并且删除墓碑不被旧记录复活", () => {
    const local = db("A", [
      task({
        attachments: [
          {
            id: "att1",
            name: "old.png",
            size: 100,
            mime: "image/png",
            relPath: "attachments/att1.png",
            updatedAt: now - 2000,
            updatedBy: "A",
          },
          {
            id: "att2",
            name: "local.pdf",
            size: 200,
            mime: "application/pdf",
            relPath: "attachments/att2.pdf",
            updatedAt: now - 1000,
            updatedBy: "A",
          },
        ],
      }),
    ]);
    const remote = db("B", [
      task({
        attachments: [
          {
            id: "att1",
            name: "old.png",
            size: 100,
            mime: "image/png",
            relPath: "attachments/att1.png",
            updatedAt: now - 500,
            updatedBy: "B",
            deletedAt: now - 500,
          },
          {
            id: "att3",
            name: "remote.jpg",
            size: 300,
            mime: "image/jpeg",
            relPath: "attachments/att3.jpg",
            updatedAt: now - 400,
            updatedBy: "B",
          },
        ],
      }),
    ]);

    const merged = mergeDB(local, remote).db;
    const atts = merged.tasks[0].attachments ?? [];
    expect(atts.map((a) => a.id)).toEqual(["att1", "att2", "att3"]);
    expect(atts.find((a) => a.id === "att1")?.deletedAt).toBe(now - 500);
  });

  it("满足 LWW 代数不变量：幂等性、交换律与结合律（以同步内容指纹衡量）", () => {
    const docA = db(
      "dev_A",
      [
        task({
          id: "t1",
          title: "A 版本",
          updatedAt: now - 3000,
          updatedBy: "dev_A",
          steps: [
            {
              id: "s1",
              title: "步骤1-A",
              completed: false,
              order: 0,
              updatedAt: now - 2000,
              updatedBy: "dev_A",
            },
          ],
        }),
        task({
          id: "t_tie",
          title: "同时间戳-A",
          updatedAt: now - 1000,
          updatedBy: "dev_A",
        }),
      ],
      {
        groups: [group({ id: "g1", name: "组-A", updatedAt: now - 2000, updatedBy: "dev_A" })],
        shared: { profile: { value: { name: "A" }, updatedAt: now - 2000, updatedBy: "dev_A" } },
      },
    );

    const docB = db(
      "dev_B",
      [
        task({
          id: "t1",
          title: "B 版本",
          updatedAt: now - 1500,
          updatedBy: "dev_B",
          steps: [
            {
              id: "s1",
              title: "步骤1-B",
              completed: true,
              order: 0,
              updatedAt: now - 1000,
              updatedBy: "dev_B",
            },
            {
              id: "s2",
              title: "步骤2-B",
              completed: false,
              order: 1,
              updatedAt: now - 1000,
              updatedBy: "dev_B",
            },
          ],
        }),
        task({
          id: "t_tie",
          title: "同时间戳-B",
          updatedAt: now - 1000,
          updatedBy: "dev_B",
        }),
        task({ id: "t_only_b", title: "仅 B", updatedAt: now - 1200, updatedBy: "dev_B" }),
      ],
      {
        groups: [group({ id: "g1", name: "组-B", updatedAt: now - 1000, updatedBy: "dev_B" })],
        shared: { profile: { value: { name: "B" }, updatedAt: now - 1000, updatedBy: "dev_B" } },
      },
    );

    const docC = db(
      "dev_C",
      [
        task({
          id: "t1",
          title: "C 版本",
          updatedAt: now - 500,
          updatedBy: "dev_C",
          steps: [
            {
              id: "s3",
              title: "步骤3-C",
              completed: true,
              order: 2,
              updatedAt: now - 500,
              updatedBy: "dev_C",
            },
          ],
        }),
        task({ id: "t_only_c", title: "仅 C", updatedAt: now - 800, updatedBy: "dev_C" }),
      ],
      {
        groups: [group({ id: "g2", name: "组-C", updatedAt: now - 500, updatedBy: "dev_C" })],
        shared: { extra: { value: 42, updatedAt: now - 500, updatedBy: "dev_C" } },
      },
    );

    // 幂等性: merge(A, A) == A 且 changed === false
    const selfMerged = mergeDB(docA, docA);
    expect(fingerprint(selfMerged.db)).toBe(fingerprint(docA));
    expect(selfMerged.changed).toBe(false);

    // 交换律: fingerprint(merge(A, B)) == fingerprint(merge(B, A))
    const ab = mergeDB(docA, docB).db;
    const ba = mergeDB(docB, docA).db;
    expect(fingerprint(ab)).toBe(fingerprint(ba));

    // 结合律: fingerprint(merge(merge(A, B), C)) == fingerprint(merge(A, merge(B, C)))
    const ab_c = mergeDB(ab, docC).db;
    const a_bc = mergeDB(docA, mergeDB(docB, docC).db).db;
    expect(fingerprint(ab_c)).toBe(fingerprint(a_bc));
  });

  it("fingerprint 兼容缺失 steps 字段且不受 shared 键顺序影响", () => {
    const legacyTask = { ...task({ id: "t_legacy" }) } as unknown as Record<string, unknown>;
    delete legacyTask.steps;
    const a = db("A", [legacyTask as unknown as Task], {
      shared: {
        b: { value: 2, updatedAt: now, updatedBy: "A" },
        a: { value: 1, updatedAt: now, updatedBy: "A" },
      },
    });
    const b = db("A", [task({ id: "t_legacy", steps: [] })], {
      shared: {
        a: { value: 1, updatedAt: now, updatedBy: "A" },
        b: { value: 2, updatedAt: now, updatedBy: "A" },
      },
    });
    expect(() => fingerprint(a)).not.toThrow();
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it("mergeDB 清理过期的子步骤与附件墓碑", () => {
    const old = now - 61 * 86400000;
    const local = db("A", [
      task({
        steps: [
          { id: "s_old", title: "old", completed: false, order: 0, updatedAt: old, updatedBy: "A", deletedAt: old },
          { id: "s_keep", title: "keep", completed: false, order: 1, updatedAt: now, updatedBy: "A" },
        ],
        attachments: [
          {
            id: "a_old",
            name: "old.txt",
            size: 1,
            mime: "text/plain",
            relPath: "attachments/old.txt",
            updatedAt: old,
            updatedBy: "A",
            deletedAt: old,
          },
        ],
      }),
    ]);
    const merged = mergeDB(local, db("B", [])).db;
    expect(merged.tasks[0].steps.map((s) => s.id)).toEqual(["s_keep"]);
    expect(merged.tasks[0].attachments).toEqual([]);
  });
});
