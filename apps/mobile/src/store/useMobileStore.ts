import { createTodoStore } from "@dolatodo/core";
import { mobileAdapter } from "../adapter/mobileAdapter";

const MOBILE_STORE_SINGLETON_KEY = "__DOLATODO_MOBILE_STORE__";

type MobileStore = ReturnType<typeof createTodoStore>;

const globalStoreHost = globalThis as typeof globalThis & {
  [MOBILE_STORE_SINGLETON_KEY]?: MobileStore;
};

export const useMobileStore: MobileStore =
  globalStoreHost[MOBILE_STORE_SINGLETON_KEY] ??
  (globalStoreHost[MOBILE_STORE_SINGLETON_KEY] = createTodoStore(mobileAdapter));
