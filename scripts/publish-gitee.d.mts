export function filesToUpload(dir: string): { name: string; path: string; size: number }[];

export function publish(options: {
  api: string;
  repo: string;
  token: string;
  dir: string;
  release: { tagName: string; name?: string; body?: string; isPrerelease?: boolean };
  retryDelayMs?: number;
}): Promise<void>;
