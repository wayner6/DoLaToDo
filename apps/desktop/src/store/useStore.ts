import { createTodoStore } from "@dolatodo/core";
import { tauriAdapter } from "../adapter/tauriAdapter";

export {
  normalizeDb,
  type ConfirmRequest,
  type DialogKind,
  type StoreState,
  type SyncStatus,
} from "@dolatodo/core";

const STORE_SINGLETON_KEY = "__DOLATODO_DESKTOP_STORE__";

type DesktopStore = ReturnType<typeof createTodoStore>;

const globalStoreHost = globalThis as typeof globalThis & {
  [STORE_SINGLETON_KEY]?: DesktopStore;
};

/**
 * 固定在 globalThis 上复用唯一 Store 实例，避免开发态 Vite HMR
 * 对同一文件生成带 `?t=` 与不带 `?t=` 两个模块副本导致部分组件读到未初始化空库。
 */
export const useStore: DesktopStore =
  globalStoreHost[STORE_SINGLETON_KEY] ??
  (globalStoreHost[STORE_SINGLETON_KEY] = createTodoStore(tauriAdapter));
