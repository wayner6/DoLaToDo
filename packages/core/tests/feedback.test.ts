import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  createTodoStore,
  normalizeDb,
  todayISO,
  type DB,
  type FeedbackEvent,
  type PlatformAdapter,
  type Settings,
} from "@dolatodo/core";

function createFeedbackTestAdapter(initial?: DB | null) {
  const kv = new Map<string, string>();
  let storedDb: DB | null = initial ?? null;
  const playCompletionSound = vi.fn();
  const playStepCompletionSound = vi.fn();
  const feedbackEvents: { event: FeedbackEvent; settings: Settings }[] = [];

  const adapter: PlatformAdapter = {
    loadDb: async () => ({ db: storedDb, path: "memory://todo-data.json" }),
    saveDb: async (db) => {
      storedDb = db;
    },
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
    playCompletionSound,
    playStepCompletionSound,
    onFeedback: (event, settings) => {
      feedbackEvents.push({ event, settings });
    },
  };

  return { adapter, playCompletionSound, playStepCompletionSound, feedbackEvents };
}

describe("completion sound and tiered feedback adapter contract", () => {
  it("plays task completion sound only on incomplete -> complete and always decouples onFeedback", async () => {
    const db = createDB("dev_feedback");
    const todo = createTask(db.deviceId, {
      listId: DEFAULT_LIST_ID,
      title: "Write tests",
      order: 0,
    });
    db.tasks.push(todo);

    const { adapter, playCompletionSound, feedbackEvents } =
      createFeedbackTestAdapter(db);
    const store = createTodoStore(adapter);
    await store.getState().init();

    // 完成任务：触发 task-complete + 提示音
    store.getState().toggleComplete(todo.id);
    expect(playCompletionSound).toHaveBeenCalledTimes(1);
    expect(feedbackEvents.map((e) => e.event)).toEqual(["task-complete"]);

    // 取消完成：仅触发 task-uncomplete，绝不播放完成音
    store.getState().toggleComplete(todo.id);
    expect(playCompletionSound).toHaveBeenCalledTimes(1);
    expect(feedbackEvents.map((e) => e.event)).toEqual([
      "task-complete",
      "task-uncomplete",
    ]);

    // 关闭完成提示音：仍触发 onFeedback（触觉独立），但不播放音效
    store.getState().updateSettings({ playCompletionSound: false });
    store.getState().toggleComplete(todo.id);
    expect(playCompletionSound).toHaveBeenCalledTimes(1);
    expect(feedbackEvents.map((e) => e.event)).toEqual([
      "task-complete",
      "task-uncomplete",
      "task-complete",
    ]);
  });

  it("emits step, star, and My Day feedback events with sound gating", async () => {
    const db = createDB("dev_steps");
    const todo = createTask(db.deviceId, {
      listId: DEFAULT_LIST_ID,
      title: "Release v0.3",
      order: 0,
    });
    db.tasks.push(todo);

    const {
      adapter,
      playCompletionSound,
      playStepCompletionSound,
      feedbackEvents,
    } = createFeedbackTestAdapter(db);
    const store = createTodoStore(adapter);
    await store.getState().init();

    store.getState().addStep(todo.id, "Verify sound assets");
    const stepId = store.getState().db.tasks.find((t) => t.id === todo.id)!.steps[0].id;

    // 勾选子步骤：触发 step-complete + 子步骤轻音（不触发主任务音）
    store.getState().toggleStep(todo.id, stepId);
    expect(playStepCompletionSound).toHaveBeenCalledTimes(1);
    expect(playCompletionSound).not.toHaveBeenCalled();

    // 取消子步骤：触发 step-uncomplete，不播音
    store.getState().toggleStep(todo.id, stepId);
    expect(playStepCompletionSound).toHaveBeenCalledTimes(1);

    // 标星 / 取消标星
    store.getState().toggleImportance(todo.id);
    store.getState().toggleImportance(todo.id);

    // 加入 / 重复加入（幂等不重发）/ 移出「我的一天」
    const today = todayISO();
    store.getState().setMyDay(todo.id, today);
    store.getState().setMyDay(todo.id, today);
    store.getState().setMyDay(todo.id, null);

    expect(feedbackEvents.map((e) => e.event)).toEqual([
      "step-complete",
      "step-uncomplete",
      "task-star",
      "task-unstar",
      "task-myday-add",
      "task-myday-remove",
    ]);
  });

  it("defaults settings.hapticsEnabled to true for legacy DBs and preserves explicit false", () => {
    const legacy = {
      schemaVersion: 1 as const,
      deviceId: "dev_legacy",
      lists: [],
      groups: [],
      tasks: [],
      shared: {},
      settings: {
        theme: "system" as const,
        playCompletionSound: true,
      },
    } as unknown as Partial<DB>;

    expect(normalizeDb(legacy).settings.hapticsEnabled).toBe(true);

    const disabled = normalizeDb({
      ...legacy,
      settings: {
        ...(legacy.settings as Settings),
        hapticsEnabled: false,
      },
    });
    expect(disabled.settings.hapticsEnabled).toBe(false);
  });

  it("supports setTaskTimeblock and clears it on duplicateTask", async () => {
    const db = createDB("dev_tb");
    const todo = createTask(db.deviceId, {
      listId: DEFAULT_LIST_ID,
      title: "Draft RFC",
      dueDate: "2026-12-20",
      order: 0,
    });
    db.tasks.push(todo);

    const { adapter } = createFeedbackTestAdapter(db);
    const store = createTodoStore(adapter);
    await store.getState().init();

    const tb = { date: "2026-12-16", startTime: "10:00", endTime: "11:00" };
    store.getState().setTaskTimeblock(todo.id, tb);

    const updatedTodo = store.getState().db.tasks.find((t) => t.id === todo.id)!;
    expect(updatedTodo.timeblock).toEqual(tb);
    expect(updatedTodo.dueDate).toBe("2026-12-20");

    // Duplicate clears timeblock so copy does not collide on timeline
    store.getState().duplicateTask(todo.id);
    const copies = store.getState().db.tasks.filter((t) => t.title === "Draft RFC" && t.id !== todo.id);
    expect(copies).toHaveLength(1);
    expect(copies[0].timeblock).toBeUndefined();

    // Clear timeblock preserves todo and dueDate
    store.getState().setTaskTimeblock(todo.id, null);
    const cleared = store.getState().db.tasks.find((t) => t.id === todo.id)!;
    expect(cleared.timeblock).toBeUndefined();
    expect(cleared.dueDate).toBe("2026-12-20");
  });
});
