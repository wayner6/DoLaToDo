import type { MessageKey } from "@macrohard-todo/core";

/** 设置里的快捷键说明；新增快捷键时同步更新 README 的表格 */
export const SHORTCUTS: readonly { keys: string; labelKey: MessageKey }[] = [
  { keys: "Ctrl + Alt + T", labelKey: "shortcut.globalAdd" },
  { keys: "Ctrl + Alt + W", labelKey: "shortcut.widget" },
  { keys: "Ctrl + N", labelKey: "shortcut.quickAdd" },
  { keys: "Ctrl + F", labelKey: "shortcut.search" },
  { keys: "↑ / ↓", labelKey: "shortcut.move" },
  { keys: "Enter", labelKey: "shortcut.open" },
  { keys: "Space", labelKey: "shortcut.toggle" },
  { keys: "Ctrl + D", labelKey: "shortcut.complete" },
  { keys: "Delete", labelKey: "shortcut.delete" },
  { keys: "Ctrl + Z", labelKey: "shortcut.undo" },
  { keys: "Ctrl + B", labelKey: "shortcut.sidebar" },
  { keys: "Ctrl + ,", labelKey: "shortcut.settings" },
  { keys: "Esc", labelKey: "shortcut.close" },
];
