import {
  doSyncWith,
  type DB,
  type SyncConfig,
  type SyncOutcome,
} from "@macrohard-todo/core";
import { tauriAdapter } from "../adapter/tauriAdapter";

export {
  isInsecureWebdavUrl,
  doSyncWith,
  resolveDataUrl,
  resolveTestUrl,
  type SyncConfig,
  type SyncOutcome,
} from "@macrohard-todo/core";

export function doSync(local: DB, cfg: SyncConfig): Promise<SyncOutcome> {
  return doSyncWith(local, cfg, tauriAdapter);
}
