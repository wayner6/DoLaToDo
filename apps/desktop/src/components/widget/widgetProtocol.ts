import type {
  DB,
  DesktopWidgetSettings,
  Locale,
  SmartViewId,
  SortKey,
  TaskPriority,
  View,
} from "@macrohard-todo/core";

export const WIDGET_EVENT_STATE = "widget:state";
export const WIDGET_EVENT_REQUEST_STATE = "widget:request-state";
export const WIDGET_EVENT_ACTION = "widget:action";
export const WIDGET_EVENT_BOUNDS = "widget:bounds";
export const WIDGET_EVENT_CLOSED = "widget:closed";
export const TRAY_EVENT_TOGGLE_WIDGET = "toggle-desktop-widget";
export const TRAY_EVENT_TOGGLE_CLICKTHROUGH = "toggle-widget-clickthrough";

export interface WidgetStatePayload {
  db: DB;
  resolvedTheme: "light" | "dark";
  locale: Locale;
}

export interface WidgetBoundsPayload {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WidgetActionPayload =
  | { type: "toggleComplete"; id: string }
  | { type: "toggleImportance"; id: string }
  | {
      type: "addTask";
      listId: string;
      title: string;
      myDay?: boolean | string;
      important?: boolean;
      priority?: TaskPriority;
      dueDate?: string;
      dueTime?: string;
    }
  | { type: "setSort"; viewKey: string; sort: SortKey }
  | { type: "updatePrefs"; patch: Partial<DesktopWidgetSettings> }
  | { type: "openMain"; viewKey?: string; taskId?: string }
  | { type: "closeWidget" };

const ALLOWED_SMART_VIEWS: readonly SmartViewId[] = [
  "all",
  "important",
  "calendar",
];

export function parseWidgetViewKey(viewKey: string): View {
  if (viewKey.startsWith("list:")) {
    return { type: "list", id: viewKey.slice(5) };
  }
  if (viewKey.startsWith("smart:")) {
    const id = viewKey.slice(6) as SmartViewId;
    if (ALLOWED_SMART_VIEWS.includes(id)) {
      return { type: "smart", id };
    }
  }
  return { type: "smart", id: "all" };
}
