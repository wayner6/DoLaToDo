/** expo、expo/fetch 与 expo-file-system 的最小替身，只实现软件内更新用到的部分 */
type Uri = string | { uri: string };
const join = (parts: Uri[]) => parts.map((p) => (typeof p === "string" ? p : p.uri)).join("/");

export const disk = new Map<string, string>();
const dirs = new Set<string>();
export const installed: string[] = [];
/** 每个下载地址的表现；未列出的地址直接成功 */
export const network = new Map<string, "broken" | "stalled" | "page">();
export const downloaded: string[] = [];
export const control: { installError?: Error; probeOrder: string[] } = { probeOrder: [] };

export function reset(): void {
  for (const box of [disk, dirs, network]) box.clear();
  installed.length = downloaded.length = 0;
  control.installError = undefined;
  control.probeOrder = [];
}

export const requireOptionalNativeModule = () => ({
  install: async (uri: string) => {
    if (control.installError) throw control.installError;
    installed.push(`${uri}=${disk.get(uri)}`);
  },
});

export async function fetch(url: string) {
  await new Promise((r) => setTimeout(r, 1 + control.probeOrder.indexOf(url) * 20));
  const type = network.get(url) === "page" ? "text/html; charset=utf-8" : "application/zip";
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": type }),
    body: new ReadableStream({
      pull: (c) => c.enqueue(new Uint8Array(64 * 1024)),
    }),
  };
}

export const Paths = { cache: { uri: "file:///cache" } };

export class Directory {
  uri: string;
  constructor(...parts: Uri[]) {
    this.uri = join(parts);
  }
  get exists() {
    return dirs.has(this.uri);
  }
  create() {
    dirs.add(this.uri);
  }
  delete() {
    dirs.delete(this.uri);
    for (const key of [...disk.keys()]) if (key.startsWith(`${this.uri}/`)) disk.delete(key);
  }
}

export class File {
  uri: string;
  constructor(...parts: Uri[]) {
    this.uri = join(parts);
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf("/") + 1);
  }
  get exists() {
    return disk.has(this.uri);
  }
  delete() {
    disk.delete(this.uri);
  }
  rename(name: string) {
    const next = this.uri.slice(0, this.uri.lastIndexOf("/") + 1) + name;
    disk.set(next, disk.get(this.uri) ?? "");
    disk.delete(this.uri);
    this.uri = next;
  }
}

export class DownloadTask {
  private reject: (err: Error) => void = () => {};
  constructor(
    private url: string,
    private target: File,
    private options: {
      signal: AbortSignal;
      onProgress: (p: { bytesWritten: number; totalBytes: number }) => void;
    },
  ) {}
  cancel() {
    this.reject(new Error("cancelled"));
  }
  downloadAsync(): Promise<File> {
    downloaded.push(this.url);
    disk.set(this.target.uri, "partial");
    return new Promise((resolve, reject) => {
      this.reject = reject;
      this.options.signal.addEventListener("abort", () => this.cancel());
      this.options.onProgress({ bytesWritten: 1, totalBytes: 2 });
      const state = network.get(this.url);
      if (state === "broken") reject(new Error("connection reset"));
      if (state) return;
      disk.set(this.target.uri, `apk from ${this.url}`);
      resolve(this.target);
    });
  }
}
