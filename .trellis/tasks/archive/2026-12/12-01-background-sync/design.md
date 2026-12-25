# Design: Mobile background sync

## New module — `apps/mobile/src/sync/backgroundSync.ts`

```ts
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { useMobileStore } from "../store/useMobileStore";

export const BACKGROUND_SYNC_TASK = "dolatodo-background-sync";

TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  try {
    const store = useMobileStore.getState();
    if (!store.ready) await store.init();
    const state = useMobileStore.getState();
    const { webdavUrl, webdavUser } = state.db.settings;
    if (!webdavUrl || !webdavUser || state.sync.running) {
      return BackgroundTask.BackgroundTaskResult.Success;
    }
    await state.syncNow();
    return useMobileStore.getState().sync.error
      ? BackgroundTask.BackgroundTaskResult.Failed
      : BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function syncBackgroundRegistration(hasWebdav: boolean): Promise<void> {
  const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
  if (hasWebdav && !registered) {
    await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
      minimumInterval: 15,
    });
  } else if (!hasWebdav && registered) {
    await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
  }
}
```

- `TaskManager.defineTask` must run at module scope, imported from `app/_layout.tsx`.
- `init()` is idempotent (`store.ts` guards `ready`/`initializing`), so the headless task can call it.
- `syncNow()` already returns early when WebDAV is missing; the task skips earlier to avoid setting a sync error.
- Check `sync.running` before calling to avoid racing the foreground handler.

## Registration — `app/_layout.tsx`

- Import `../src/sync/backgroundSync` so the task is defined even on cold start.
- When `ready` is true, derive `hasWebdav = Boolean(settings.webdavUrl && settings.webdavUser)` and call
  `syncBackgroundRegistration(hasWebdav)` (fire-and-forget with `.catch`).
- Re-run when those settings change (effect deps: `webdavUrl`, `webdavUser`).
- Guard errors (web / unsupported platform) so the UI never blocks.

## App config — `apps/mobile/app.config.ts`

- Add `"expo-background-task"` to `plugins`.
- The plugin adds the iOS `processing` background mode and the BGTaskScheduler identifiers.
- No new permissions are needed on Android (WorkManager).

## Dependencies

- `expo-background-task` and `expo-task-manager` via `npx expo install` (SDK-matched).
- Both are native modules: **dev client and release builds must be rebuilt**.

## Platform behavior

- **Android**: WorkManager; `minimumInterval` is 15 minutes (system may batch).
- **iOS**: BGTaskScheduler, opportunistic. The task does not run if the user force-quits
  the app, and the system may skip it under low battery or low usage.
- Background execution time is short; the existing sync is one WebDAV round-trip plus
  attachment uploads, which is acceptable.

## Verification

- On app start, log `BackgroundTask.getStatusAsync()` (restricted/available) and
  `TaskManager.isTaskRegisteredAsync()` in dev.
- Dev-only trigger (optional): `BackgroundTask.triggerTaskWorkerForTestingAsync()` from a
  `__DEV__` guard, so the task can be exercised without waiting.
- Android: configure WebDAV, background the app, wait for a run (or use the test trigger),
  then confirm the DB changed (e.g. a task added on desktop appears).
- iOS: same, but expect opportunistic scheduling; document that force-quit disables it.

## Risks

- **iOS scheduling is not guaranteed** — document expectations and rely on foreground
  sync for correctness.
- **OEM battery managers** may delay WorkManager on Android; users can whitelist the app.
- **SecureStore in background** must be accessible; it is used by `syncNow` for the
  WebDAV password. If unavailable, the task fails silently.
- **Duplicate registration** — check `isTaskRegisteredAsync` before registering.
- **Native rebuild** required for both dev and release artifacts.
