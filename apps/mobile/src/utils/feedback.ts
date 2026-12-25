import * as Haptics from "expo-haptics";
import type { AudioPlayer } from "expo-audio";
import {
  createLogger,
  formatLogError,
  type FeedbackEvent,
  type Settings,
} from "@dolatodo/core";

const log = createLogger("mobile.feedback");

// 静态 require 供 Metro 打包内置短音效（与桌面 Web Audio 同一钢片琴声学配方）
// eslint-disable-next-line @typescript-eslint/no-require-imports
const COMPLETE_SOUND = require("../../assets/sounds/complete.wav") as number;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const STEP_COMPLETE_SOUND = require("../../assets/sounds/step-complete.wav") as number;

interface ExpoAudioModuleLike {
  createAudioPlayer: (source: number) => AudioPlayer;
  setAudioModeAsync: (mode: {
    playsInSilentMode: boolean;
    interruptionMode: "mixWithOthers";
    shouldPlayInBackground: boolean;
  }) => Promise<void>;
}

const POOL_SIZE = 2;

let audioModule: ExpoAudioModuleLike | null | undefined = undefined;
let audioModeConfigured = false;
let warnedMissingNative = false;

interface SoundPool {
  source: number;
  players: AudioPlayer[];
  cursor: number;
}

const pools: Record<"task" | "step", SoundPool> = {
  task: { source: COMPLETE_SOUND, players: [], cursor: 0 },
  step: { source: STEP_COMPLETE_SOUND, players: [], cursor: 0 },
};

function resolveAudioModule(): ExpoAudioModuleLike | null {
  if (audioModule !== undefined) return audioModule;
  try {
    // 动态 require，确保在尚未重新 prebuild 的旧 Dev Build 上优雅降级不崩溃
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-audio") as ExpoAudioModuleLike;
    if (
      typeof mod?.createAudioPlayer === "function" &&
      typeof mod?.setAudioModeAsync === "function"
    ) {
      audioModule = mod;
      return audioModule;
    }
  } catch (err) {
    if (!warnedMissingNative) {
      warnedMissingNative = true;
      log.warn("expo-audio native module unavailable; completion sound skipped until rebuild", {
        error: formatLogError(err),
      });
    }
  }
  audioModule = null;
  return null;
}

async function ensurePoliteAudioMode(mod: ExpoAudioModuleLike): Promise<void> {
  if (audioModeConfigured) return;
  audioModeConfigured = true;
  try {
    await mod.setAudioModeAsync({
      // 尊重系统静音键（iOS 静音拨片 / Android 静音与振动模式不发声）
      playsInSilentMode: false,
      // 与音乐/播客混音，绝不打断用户正在听的音频
      interruptionMode: "mixWithOthers",
      shouldPlayInBackground: false,
    });
  } catch (err) {
    log.warn("Failed to configure expo-audio mode", {
      error: formatLogError(err),
    });
  }
}

function playPooledSound(kind: "task" | "step"): void {
  const mod = resolveAudioModule();
  if (!mod) return;
  void (async () => {
    try {
      await ensurePoliteAudioMode(mod);
      const pool = pools[kind];
      let player: AudioPlayer;
      if (pool.players.length < POOL_SIZE) {
        player = mod.createAudioPlayer(pool.source);
        pool.players.push(player);
      } else {
        player = pool.players[pool.cursor % pool.players.length];
        pool.cursor = (pool.cursor + 1) % pool.players.length;
        await player.seekTo(0);
      }
      player.play();
    } catch (err) {
      if (!warnedMissingNative) {
        warnedMissingNative = true;
        log.warn("Mobile completion sound playback failed", {
          kind,
          error: formatLogError(err),
        });
      }
    }
  })();
}

/** 播放主任务完成清脆提示音（支持连点 2 路叠加，尊重静音键且不打断音乐） */
export function playMobileCompletionSound(): void {
  playPooledSound("task");
}

/** 播放子步骤完成轻提示音 */
export function playMobileStepSound(): void {
  playPooledSound("step");
}

/**
 * 微软 Fluent 2 / Apple HIG 分级触觉反馈：
 * - task-complete：Notification.Success（确认双震，与完成音 0ms 同步）
 * - step-complete：Selection（更轻的小步骤勾选反馈）
 * - task-star / task-myday-add：Impact.Light（清脆轻按开关手感）
 * - 取消/移除类操作：静默，不给正向奖赏震动
 */
export function triggerMobileFeedback(
  event: FeedbackEvent,
  settings: Pick<Settings, "hapticsEnabled">,
): void {
  if (settings.hapticsEnabled === false) return;
  try {
    switch (event) {
      case "task-complete":
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
        break;
      case "step-complete":
        void Haptics.selectionAsync().catch(() => {});
        break;
      case "task-star":
      case "task-myday-add":
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
        break;
      case "task-uncomplete":
      case "step-uncomplete":
      case "task-unstar":
      case "task-myday-remove":
        break;
    }
  } catch (err) {
    log.debug("Haptic feedback skipped", { event, error: formatLogError(err) });
  }
}

/** 设置页开启触觉震动开关时的轻量即时试震 */
export function previewMobileHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}
