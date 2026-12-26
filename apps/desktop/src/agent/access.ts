import { create } from "zustand";
import { api } from "../adapter/api";

interface AgentAccess {
  enabled: boolean;
  /** agent 用来启动连接程序的可执行文件；浏览器预览时为空 */
  program: string;
  /** 启动时调用：读取开关状态，打开时开始接受连接 */
  start: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
}

const attach = async () => (await import("./bridge")).attachAgentBridge();

export const useAgentAccess = create<AgentAccess>((set) => ({
  enabled: false,
  program: "",
  start: async () => {
    const status = await api.agentStatus();
    set(status);
    if (status.enabled) await attach();
  },
  setEnabled: async (enabled) => {
    if (enabled) await attach();
    await api.setAgentEnabled(enabled);
    set({ enabled });
  },
}));

/** 路径带引号，agent 直接当命令用也不会在空格处断开 */
export const agentCommand = (program: string) => `"${program}" --mcp`;
