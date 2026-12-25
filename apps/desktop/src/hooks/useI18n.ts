import { useCallback, useSyncExternalStore } from "react";
import {
  resolveLocale,
  setActiveLocale,
  setSystemLocaleOverride,
  t as coreT,
  type Locale,
  type MessageKey,
  type TranslateParams,
} from "@dolatodo/core";
import { useStore } from "../store/useStore";

let osLocaleTag: string | null = null;
const listeners = new Set<() => void>();

function subscribeOsLocale(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getOsLocaleSnapshot() {
  return osLocaleTag;
}

/** Called once from App.tsx with Rust `get_system_locale()` result */
export function applyDesktopSystemLocale(tag: string | null): void {
  const normalized = tag?.trim() || null;
  if (normalized === osLocaleTag) return;
  osLocaleTag = normalized;
  setSystemLocaleOverride(normalized);
  const pref = useStore.getState().db.settings.language;
  setActiveLocale(resolveLocale(pref));
  for (const listener of listeners) listener();
}

export function useI18n(): {
  locale: Locale;
  t: (key: MessageKey, params?: TranslateParams) => string;
} {
  const langPref = useStore((s) => s.db.settings.language);
  const osLocale = useSyncExternalStore(subscribeOsLocale, getOsLocaleSnapshot);
  const locale = resolveLocale(langPref, osLocale ?? undefined);
  setActiveLocale(locale);

  const translate = useCallback(
    (key: MessageKey, params?: TranslateParams) => coreT(key, params, locale),
    [locale],
  );

  return { locale, t: translate };
}
