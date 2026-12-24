const rows = () =>
  Array.from(document.querySelectorAll<HTMLElement>(".main .task-row[data-task-id]"));

/** 把焦点移到指定的任务行，找不到时移到第一行；没有任务时返回 false */
export function focusTaskRow(taskId?: string | null): boolean {
  const all = rows();
  const row = all.find((r) => r.dataset.taskId === taskId) ?? all[0];
  row?.focus();
  return Boolean(row);
}

export function adjacentRow(row: HTMLElement, step: 1 | -1): HTMLElement | undefined {
  const all = rows();
  return all[all.indexOf(row) + step];
}

export function revealTaskRow(taskId: string): void {
  rows()
    .find((r) => r.dataset.taskId === taskId)
    ?.scrollIntoView({ block: "center" });
}
