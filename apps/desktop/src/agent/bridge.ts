/** AI 接入在界面进程里的一端。只有开关打开时才会加载，启动软件不受影响。 */
import { Channel, invoke } from "@tauri-apps/api/core";
import { useStore } from "../store/useStore";
import { DESKTOP_APP_VERSION } from "../utils/updater";
import { AgentError } from "./errors";
import { createAgentHub, type AgentEvent } from "./hub";
import type { AgentStore } from "./tools";

export const liveStore: AgentStore = {
  read: () => {
    const { ready, loadError, db } = useStore.getState();
    if (!ready || loadError) {
      throw new AgentError(
        "APP_NOT_READY",
        "DoLaToDo could not load its data, so nothing was read or changed. Ask the user to open DoLaToDo and follow the message there.",
      );
    }
    return db;
  },
  write: async (next) => {
    useStore.getState().applyAgentChange(next);
    await useStore.getState().flushSave();
  },
  syncConfigured: () => {
    const { webdavUrl, webdavUser } = useStore.getState().db.settings;
    return Boolean(webdavUrl && webdavUser);
  },
};

let attached: Promise<void> | null = null;

/** 告诉 Rust 界面已能处理 agent 消息；重复调用只生效一次 */
export function attachAgentBridge(): Promise<void> {
  attached ??= (async () => {
    const events = new Channel<AgentEvent>();
    events.onmessage = createAgentHub(
      liveStore,
      (id, line) => invoke<void>("agent_send", { id, line }),
      DESKTOP_APP_VERSION,
    );
    await invoke<void>("agent_attach", { events });
  })().catch((err: unknown) => {
    attached = null;
    throw err;
  });
  return attached;
}
