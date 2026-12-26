const BASE_URL = import.meta.env.BASE_URL || "/";

export function assetUrl(relPath: string): string {
  return `${BASE_URL}${relPath.replace(/^\/+/, "")}`;
}
