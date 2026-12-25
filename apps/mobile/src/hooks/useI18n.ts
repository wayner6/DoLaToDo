import { useCallback } from "react";
import { I18nManager, NativeModules, Platform, Settings } from "react-native";
import {
  resolveLocale,
  setActiveLocale,
  setSystemLocaleOverride,
  t as coreT,
  type Locale,
  type MessageKey,
  type TranslateParams,
} from "@dolatodo/core";
import { useMobileStore } from "../store/useMobileStore";

interface ExpoLocalizationLike {
  getLocales?: () => Array<{ languageTag?: string; languageCode?: string }>;
}

/**
 * 读取 iOS / Android 真实系统首选语言：
 * React Native / Hermes 在 iOS（尤其是 Expo Go）中 `navigator.language` 常为空，
 * 而 `Intl.DateTimeFormat().resolvedOptions().locale` 会返回当前应用包语言（如 `en-CN`），
 * 因此优先读取原生系统首选语言列表（`ExpoLocalization` → `AppleLanguages` → `I18nManager`）。
 */
export function detectMobileSystemLocale(): string | null {
  try {
    const expoGlobal = globalThis as {
      expo?: { modules?: { ExpoLocalization?: ExpoLocalizationLike } };
    };
    const expoLoc = expoGlobal.expo?.modules?.ExpoLocalization;
    const locales = expoLoc?.getLocales?.();
    if (Array.isArray(locales) && locales.length > 0) {
      const first = locales[0];
      if (first?.languageTag) return first.languageTag;
      if (first?.languageCode) return first.languageCode;
    }
  } catch {
    /* ignore */
  }

  if (Platform.OS === "ios") {
    try {
      const langs = Settings.get("AppleLanguages");
      if (Array.isArray(langs) && typeof langs[0] === "string" && langs[0]) {
        return langs[0];
      }
      const appleLocale = Settings.get("AppleLocale");
      if (typeof appleLocale === "string" && appleLocale) {
        return appleLocale;
      }
    } catch {
      /* ignore */
    }
    try {
      const settings = NativeModules?.SettingsManager?.settings as
        | { AppleLanguages?: string[]; AppleLocale?: string }
        | undefined;
      if (Array.isArray(settings?.AppleLanguages) && settings.AppleLanguages[0]) {
        return settings.AppleLanguages[0];
      }
      if (settings?.AppleLocale) return settings.AppleLocale;
    } catch {
      /* ignore */
    }
  }

  try {
    const constants = I18nManager.getConstants?.() as
      | { localeIdentifier?: string }
      | undefined;
    if (constants?.localeIdentifier) {
      return constants.localeIdentifier;
    }
  } catch {
    /* ignore */
  }

  try {
    const localeId = (
      NativeModules?.I18nManager as { localeIdentifier?: string } | undefined
    )?.localeIdentifier;
    if (localeId) return localeId;
  } catch {
    /* ignore */
  }

  return null;
}

export function applyMobileSystemLocale(): void {
  const detected = detectMobileSystemLocale();
  if (detected) {
    setSystemLocaleOverride(detected);
  }
}

// 模块加载时立即注入真实原生系统语言，确保首帧与 store.init() 前即生效
applyMobileSystemLocale();

export function useI18n(): {
  locale: Locale;
  t: (key: MessageKey, params?: TranslateParams) => string;
} {
  const langPref = useMobileStore((s) => s.db.settings.language);
  const locale = resolveLocale(langPref);
  setActiveLocale(locale);

  const translate = useCallback(
    (key: MessageKey, params?: TranslateParams) => coreT(key, params, locale),
    [locale],
  );

  return { locale, t: translate };
}
