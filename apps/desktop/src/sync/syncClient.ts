import {
  doSyncWith,
  type DB,
  type SyncConfig,
  type SyncOutcome,
} from "@dolatodo/core";
import { tauriAdapter } from "../adapter/tauriAdapter";

export {
  isInsecureWebdavUrl,
  doSyncWith,
  resolveDataUrl,
  resolveTestUrl,
  type SyncConfig,
  type SyncOutcome,
} from "@dolatodo/core";

export function doSync(local: DB, cfg: SyncConfig): Promise<SyncOutcome> {
  return doSyncWith(local, cfg, tauriAdapter);
}
