/** 内存文件系统，只实现 mobileAdapter 用到的部分 */
export const documentDirectory = "file:///doc/";
export const files = new Map<string, string>();
const dirs = new Set<string>();
/** 设为路径片段时，对应操作抛错，用来模拟磁盘故障 */
export const fail: { read?: string; copyTo?: string; moveTo?: string } = {};

const hit = (path: string, part?: string) => part !== undefined && path.includes(part);

export function reset(): void {
  files.clear();
  dirs.clear();
  for (const key of Object.keys(fail) as (keyof typeof fail)[]) delete fail[key];
}

export async function getInfoAsync(path: string) {
  const text = files.get(path);
  if (text !== undefined) {
    return { exists: true, isDirectory: false, size: text.length, modificationTime: 1_700_000_000 };
  }
  return { exists: dirs.has(path), isDirectory: dirs.has(path) };
}
export async function makeDirectoryAsync(path: string): Promise<void> {
  dirs.add(path);
}
export async function readDirectoryAsync(path: string): Promise<string[]> {
  return [...files.keys()].filter((f) => f.startsWith(path)).map((f) => f.slice(path.length));
}
export async function readAsStringAsync(path: string): Promise<string> {
  const text = files.get(path);
  if (text === undefined || hit(path, fail.read)) throw new Error("read failed");
  return text;
}
export async function writeAsStringAsync(path: string, text: string): Promise<void> {
  files.set(path, text);
}
export async function copyAsync({ from, to }: { from: string; to: string }): Promise<void> {
  if (hit(to, fail.copyTo)) throw new Error("disk full");
  files.set(to, await readAsStringAsync(from));
}
export async function moveAsync({ from, to }: { from: string; to: string }): Promise<void> {
  if (hit(to, fail.moveTo)) throw new Error("move failed");
  files.set(to, files.get(from) ?? "");
  files.delete(from);
}
export async function deleteAsync(path: string): Promise<void> {
  files.delete(path);
}
