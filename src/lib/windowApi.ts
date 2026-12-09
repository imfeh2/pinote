import { invoke } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { logError, logInfo } from "@/lib/logger";
import type { WindowBounds, WindowVisibility } from "@/lib/windowStateCache";

const NOTE_WINDOW_LABEL_PREFIX = "note-";

interface OpenNoteWindowOptions {
  notePath?: string;
  visibility?: WindowVisibility;
  focus?: boolean;
  alwaysOnTop?: boolean;
  readOnly?: boolean;
  opacity?: number;
  scrollTop?: number;
  bounds?: WindowBounds;
  width?: number;
  height?: number;
  skipTaskbar?: boolean;
  centerOnCreate?: boolean;
  sourceWindowId?: string;
  sourceOpacity?: number;
}

export interface OpenedNoteWindow {
  windowId: string;
  noteId: string;
  notePath: string;
  visibility: WindowVisibility;
  alwaysOnTop: boolean;
  readOnly: boolean;
  opacity: number;
  scrollTop: number;
  bounds: WindowBounds;
  updatedAt: string;
}

export type RuntimePlatform = "windows" | "macos" | "other";

export interface GlobalShortcutConfig {
  newNote: string;
  restoreWindow: string;
  showAllHiddenWindows: string;
  toggleVisibleWindows: string;
}

export interface GlobalShortcutRegistrationSnapshot {
  newNote: boolean;
  restoreWindow: boolean;
  showAllHiddenWindows: boolean;
  toggleVisibleWindows: boolean;
  errors: string[];
}

function isNoteWindowLabel(label: string) {
  return label.startsWith(NOTE_WINDOW_LABEL_PREFIX);
}

export async function openSettingsWindow(section?: string) {
  logInfo("window-api", "show_settings_window_requested");
  try {
    await invoke("show_settings_window", { section });
    if (section) {
      const settingsWindow = await WebviewWindow.getByLabel("settings");
      await settingsWindow?.emit("settings-section-requested", { section });
    }
    logInfo("window-api", "show_settings_window_finished");
  } catch (error) {
    logError("window-api", "show_settings_window_failed", error);
    throw error;
  }
}

export async function showWindowsSnapOverlay() {
  await invoke("show_windows_snap_overlay");
}

export async function showAllHiddenNoteWindows() {
  await invoke("show_all_hidden_note_windows");
}

export async function getOpenWithPinoteEnabled() {
  return invoke<boolean>("get_open_with_pinote_enabled");
}

export async function setOpenWithPinoteEnabled(enabled: boolean) {
  return invoke<boolean>("set_open_with_pinote_enabled", { enabled });
}

export async function getDefaultMarkdownOpenEnabled() {
  return invoke<boolean>("get_default_markdown_open_enabled");
}

export async function setDefaultMarkdownOpenEnabled(enabled: boolean) {
  return invoke<boolean>("set_default_markdown_open_enabled", { enabled });
}

export async function getRuntimePlatform() {
  return invoke<RuntimePlatform>("get_runtime_platform");
}

let globalShortcutQueue: Promise<unknown> = Promise.resolve();

function enqueueGlobalShortcutTask<T>(task: () => Promise<T>): Promise<T> {
  const next = globalShortcutQueue.then(task, task);
  globalShortcutQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function setGlobalShortcuts(shortcuts: GlobalShortcutConfig) {
  return enqueueGlobalShortcutTask(() =>
    invoke<GlobalShortcutRegistrationSnapshot>("set_global_shortcuts", {
      shortcuts,
    }),
  );
}

export async function pauseGlobalShortcuts() {
  return enqueueGlobalShortcutTask(() =>
    invoke<void>("pause_global_shortcuts"),
  );
}

export async function resumeGlobalShortcuts() {
  return enqueueGlobalShortcutTask(() =>
    invoke<GlobalShortcutRegistrationSnapshot>("resume_global_shortcuts"),
  );
}

export async function setNoteWindowsSkipTaskbar(skipTaskbar: boolean) {
  const windows = await WebviewWindow.getAll();
  const targets = windows.filter((window) => isNoteWindowLabel(window.label));
  const results = await Promise.allSettled(
    targets.map((window) => window.setSkipTaskbar(skipTaskbar)),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status === "rejected") throw failed.reason;
}

export async function bringNoteWindowsBackOnScreen() {
  return invoke<number>("bring_note_windows_back_on_screen");
}

export async function openNoteWindow(options: OpenNoteWindowOptions = {}) {
  const command = options.notePath ? "open_note_window" : "create_note_window";
  const opened = await invoke<OpenedNoteWindow>(command, { options });
  logInfo("window-api", "open_note_window_finished", {
    noteId: opened.noteId,
    notePath: opened.notePath,
    windowId: opened.windowId,
  });
  return opened;
}
