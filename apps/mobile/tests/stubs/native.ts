/** react-native、expo-secure-store 与 expo-sharing 的最小替身 */
export const Platform = { OS: "ios" };
export const NativeModules = {};
const secrets = new Map<string, string>();
export const getItemAsync = async (key: string) => secrets.get(key) ?? null;
export const setItemAsync = async (key: string, value: string) => void secrets.set(key, value);
export const deleteItemAsync = async (key: string) => void secrets.delete(key);
export const AppState = {
  currentState: "active",
  listeners: new Set<(state: string) => void>(),
  addEventListener(_type: string, fn: (state: string) => void) {
    AppState.listeners.add(fn);
    return { remove: () => AppState.listeners.delete(fn) };
  },
};
