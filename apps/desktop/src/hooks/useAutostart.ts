import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { create } from "zustand";

interface Autostart {
  enabled: boolean;
  refresh: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
}

/** 系统的开机自启开关；设置页和 AI 接入窗口共用，保持一致 */
export const useAutostart = create<Autostart>((set) => ({
  enabled: false,
  refresh: async () => {
    const enabled = await isEnabled().catch(() => false);
    set({ enabled });
  },
  setEnabled: async (next) => {
    await (next ? enable() : disable());
    set({ enabled: await isEnabled() });
  },
}));
