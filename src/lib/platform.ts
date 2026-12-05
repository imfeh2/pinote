import {
  Effect,
  EffectState,
  type getCurrentWindow,
} from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { logError } from "@/lib/logger";
import { getRuntimePlatform, type RuntimePlatform } from "@/lib/windowApi";
import type { Settings, WindowsGlassEffect } from "@/stores/settings";

export interface PlatformCapabilities {
  platform: RuntimePlatform;
  usesMacosShortcutSymbols: boolean;
  usesNativeOverlayTitleBar: boolean;
  showsWindowBorderWhenUnmaximized: boolean;
  hasWindowsShellIntegration: boolean;
  glassEffectMode: "windows" | "macos" | "none";
  supportsWindowsSnapOverlay: boolean;
}

const MACOS_MODIFIER_SYMBOLS: Record<string, string> = {
  alt: "⌥",
  ctrl: "⌃",
  shift: "⇧",
  meta: "⌘",
};

export function guessInitialPlatform(): RuntimePlatform {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Windows/i.test(ua)) return "windows";
  return "other";
}

export function getPlatformCapabilities(
  platform: RuntimePlatform,
): PlatformCapabilities {
  return {
    platform,
    usesMacosShortcutSymbols: platform === "macos",
    usesNativeOverlayTitleBar: platform === "macos",
    showsWindowBorderWhenUnmaximized: platform === "other",
    hasWindowsShellIntegration: platform === "windows",
    glassEffectMode:
      platform === "windows"
        ? "windows"
        : platform === "macos"
          ? "macos"
          : "none",
    supportsWindowsSnapOverlay: platform === "windows",
  };
}

export function formatModifierLabel(
  modifier: string,
  platform: RuntimePlatform,
  fallback: string,
): string {
  if (platform === "macos" && modifier in MACOS_MODIFIER_SYMBOLS) {
    return MACOS_MODIFIER_SYMBOLS[modifier];
  }
  return fallback;
}

export function useRuntimePlatform(): RuntimePlatform | null {
  const [runtimePlatform, setRuntimePlatform] =
    useState<RuntimePlatform | null>(null);

  useEffect(() => {
    let active = true;
    getRuntimePlatform()
      .then((platform) => {
        if (!active) return;
        setRuntimePlatform(platform);
      })
      .catch(() => {
        if (!active) return;
        setRuntimePlatform("other");
      });
    return () => {
      active = false;
    };
  }, []);

  return runtimePlatform;
}

export function useResolvedRuntimePlatform(): RuntimePlatform {
  const detected = useRuntimePlatform();
  const [initial] = useState<RuntimePlatform>(() => guessInitialPlatform());
  return detected ?? initial;
}

function getWindowsPrimaryEffect(effect: WindowsGlassEffect) {
  if (effect === "mica") return Effect.Mica;
  if (effect === "acrylic") return Effect.Acrylic;
  if (effect === "blur") return Effect.Blur;
  return null;
}

function getWindowsFallbackEffects(effect: WindowsGlassEffect) {
  if (effect === "mica") return [Effect.Acrylic, Effect.Blur];
  if (effect === "acrylic") return [Effect.Blur];
  return [];
}

export async function applyNoteWindowGlassEffect(
  appWindow: ReturnType<typeof getCurrentWindow>,
  platform: RuntimePlatform,
  settings: Pick<Settings, "noteGlassEffectWindows" | "noteGlassEffectMacos">,
  isCancelled: () => boolean = () => false,
) {
  if (isCancelled()) return;
  const { glassEffectMode } = getPlatformCapabilities(platform);
  if (glassEffectMode === "windows") {
    const selectedEffect = settings.noteGlassEffectWindows;
    const primaryEffect = getWindowsPrimaryEffect(selectedEffect);
    if (!primaryEffect) {
      await appWindow.clearEffects().catch((error) => {
        logError("note-window", "clear_effects_failed", error, {
          platform,
          reason: "windows_none",
        });
      });
      return;
    }
    const effectsToTry = [
      primaryEffect,
      ...getWindowsFallbackEffects(selectedEffect),
    ];
    for (const effect of effectsToTry) {
      if (isCancelled()) return;
      const applied = await appWindow
        .setEffects({ effects: [effect] })
        .then(() => true)
        .catch(() => false);
      if (applied || isCancelled()) return;
    }
    if (isCancelled()) return;
    await appWindow.clearEffects().catch((error) => {
      logError("note-window", "clear_effects_failed", error, {
        platform,
        reason: "windows_fallback_failed",
      });
    });
    return;
  }

  if (glassEffectMode === "macos") {
    if (!settings.noteGlassEffectMacos) {
      await appWindow.clearEffects().catch((error) => {
        logError("note-window", "clear_effects_failed", error, {
          platform,
          reason: "macos_disabled",
        });
      });
      return;
    }
    await appWindow
      .setEffects({
        effects: [Effect.HudWindow],
        state: EffectState.Active,
        radius: 8,
      })
      .catch((error) => {
        logError("note-window", "apply_macos_glass_effect_failed", error, {
          platform,
        });
      });
    return;
  }

  await appWindow.clearEffects().catch((error) => {
    logError("note-window", "clear_effects_failed", error, {
      platform,
      reason: "other_platform",
    });
  });
}
