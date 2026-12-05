import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { exists, mkdir } from "@tauri-apps/plugin-fs";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertDialog } from "@/components/AlertDialog";
import { AboutSection } from "@/components/settings/AboutSection";
import { AppearanceSection } from "@/components/settings/AppearanceSection";
import { ChangelogSection } from "@/components/settings/ChangelogSection";
import { ContextMenuSection } from "@/components/settings/ContextMenuSection";
import { HistorySection } from "@/components/settings/HistorySection";
import { LegacyNotesDialog } from "@/components/settings/LegacyNotesDialog";
import { PreferencesSection } from "@/components/settings/PreferencesSection";
import { SettingsSidebar } from "@/components/settings/SettingsSidebar";
import { SettingsWindowControls } from "@/components/settings/SettingsWindowControls";
import { ShortcutsSection } from "@/components/settings/ShortcutsSection";
import {
  type GlobalShortcutKey,
  type SettingsSection,
  type ShortcutKey,
  sections,
} from "@/components/settings/shared";
import { UpdateDialog } from "@/components/settings/UpdateDialog";
import { WindowSection } from "@/components/settings/WindowSection";
import { useInterfaceFont } from "@/hooks/useInterfaceFont";
import { useSettings } from "@/hooks/useSettings";
import { useTheme } from "@/hooks/useTheme";
import { exportAppData } from "@/lib/dataExport";
import { saveDiagnosticReport } from "@/lib/diagnostics";
import { feedbackUrl } from "@/lib/feedback";
import { getLegacyNoteCount } from "@/lib/legacyNotes";
import { logError } from "@/lib/logger";
import {
  type NoteHistorySearchResult,
  type NoteHistorySearchSnapshot,
  searchNoteHistory,
} from "@/lib/noteHistory";
import { resolveDefaultNotesDirectory } from "@/lib/notes";
import { normalizeShortcut } from "@/lib/shortcuts";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  subscribeUpdateState,
  type UpdateSnapshot,
} from "@/lib/updater";
import { cn } from "@/lib/utils";
import {
  bringNoteWindowsBackOnScreen,
  getDefaultMarkdownOpenEnabled,
  getOpenWithPinoteEnabled,
  getRuntimePlatform,
  openNoteWindow,
  type RuntimePlatform,
  setDefaultMarkdownOpenEnabled,
  setGlobalShortcuts,
  setNoteWindowsSkipTaskbar,
  setOpenWithPinoteEnabled,
} from "@/lib/windowApi";

import type { SettingsPatch } from "@/stores/settingsStore";

const REPOSITORY_URL = "https://github.com/imfeh2/pinote";
const HISTORY_SEARCH_DEBOUNCE_MS = 120;
const settingsSections = new Set<SettingsSection>(
  sections.map((section) => section.id),
);
const emptyGlobalShortcutRegistration: Record<
  GlobalShortcutKey,
  boolean | null
> = {
  newNote: null,
  restoreWindow: null,
  showAllHiddenWindows: null,
  toggleVisibleWindows: null,
};

function guessInitialPlatform(): RuntimePlatform {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Windows/i.test(ua)) return "windows";
  return "other";
}

function getErrorMessage(error: unknown, t: TFunction<"settings">) {
  void error;
  return t("errors.unknown");
}

function formatDateTime(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getUpdateStatusText(
  snapshot: UpdateSnapshot,
  t: TFunction<"settings">,
) {
  if (snapshot.state === "idle") return t("updateStatus.idle");
  if (snapshot.state === "checking") return t("updateStatus.checking");
  if (snapshot.state === "available") {
    return t("updateStatus.available", {
      version: snapshot.latestVersion ?? t("common.unknown"),
    });
  }
  if (snapshot.state === "upToDate") return t("updateStatus.upToDate");
  if (snapshot.state === "downloading") {
    if (snapshot.downloadProgress !== null) {
      return t("updateStatus.downloadingProgress", {
        progress: snapshot.downloadProgress,
      });
    }
    return t("updateStatus.downloading");
  }
  if (snapshot.state === "readyToRestart") {
    return t("updateStatus.readyToRestart");
  }
  if (snapshot.state === "error") return t("updateStatus.failed");
  return t("updateStatus.unavailable");
}

function getInitialSection(): SettingsSection {
  const params = new URLSearchParams(window.location.search);
  const section = params.get("section");
  if (section && settingsSections.has(section as SettingsSection)) {
    return section as SettingsSection;
  }
  return "appearance";
}

export function SettingsApp() {
  useTheme();
  useInterfaceFont();
  const { t, i18n } = useTranslation("settings");
  const { settings, updateSettings: saveSettings } = useSettings();
  const [settingsError, setSettingsError] = useState(false);
  const settingsErrorFocusRef = useRef<HTMLElement | null>(null);
  const updateSettings = useCallback(
    (patch: SettingsPatch) => {
      setSettingsError(false);
      const operation = saveSettings(patch);
      void operation.then(
        () => setSettingsError(false),
        () => {
          settingsErrorFocusRef.current =
            document.activeElement as HTMLElement | null;
          setSettingsError(true);
        },
      );
      return operation;
    },
    [saveSettings],
  );
  const settingsWindow = useMemo(() => getCurrentWindow(), []);
  const [activeSection, setActiveSection] = useState<SettingsSection>(() =>
    getInitialSection(),
  );
  const [shortcutInvalid, setShortcutInvalid] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupBusy, setStartupBusy] = useState(false);
  const [startupEnabled, setStartupEnabled] = useState<boolean | null>(null);
  const [contextMenuEnabled, setContextMenuEnabled] = useState<boolean | null>(
    null,
  );
  const [defaultOpenEnabled, setDefaultOpenEnabled] = useState<boolean | null>(
    null,
  );
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateActionError, setUpdateActionError] = useState<string | null>(
    null,
  );
  const [updateSnapshot, setUpdateSnapshot] = useState<UpdateSnapshot>(() =>
    getUpdateState(),
  );
  const [updateDialogDismissedVersion, setUpdateDialogDismissedVersion] =
    useState<string | null>(null);
  const pendingUpdateCheckVersionRef = useRef<string | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [legacyNoteCount, setLegacyNoteCount] = useState(0);
  const [aboutError, setAboutError] = useState<string | null>(null);
  const [dataExportBusy, setDataExportBusy] = useState(false);
  const dataExportPending = useRef(false);
  const [dataExportCount, setDataExportCount] = useState<number | null>(null);
  const [dataExportError, setDataExportError] = useState(false);
  const [diagnosticBusy, setDiagnosticBusy] = useState(false);
  const [diagnosticFileCount, setDiagnosticFileCount] = useState<number | null>(
    null,
  );
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [notesDirectoryError, setNotesDirectoryError] = useState<string | null>(
    null,
  );
  const [notesDirectoryBusy, setNotesDirectoryBusy] = useState(false);
  const [defaultNotesDirectory, setDefaultNotesDirectory] = useState("");
  const [contextMenuBusy, setContextMenuBusy] = useState(false);
  const [contextMenuError, setContextMenuError] = useState<string | null>(null);
  const [defaultOpenBusy, setDefaultOpenBusy] = useState(false);
  const [defaultOpenError, setDefaultOpenError] = useState<string | null>(null);
  const [taskbarBusy, setTaskbarBusy] = useState(false);
  const [taskbarError, setTaskbarError] = useState<"save" | "apply" | null>(
    null,
  );
  const [bringNotesBackBusy, setBringNotesBackBusy] = useState(false);
  const [bringNotesBackError, setBringNotesBackError] = useState<string | null>(
    null,
  );
  const [bringNotesBackCount, setBringNotesBackCount] = useState<number | null>(
    null,
  );
  const [historyRequest, setHistoryRequest] = useState({ query: "" });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState<NoteHistorySearchSnapshot>(
    {
      results: [],
      total: 0,
    },
  );
  const [historyOpeningPath, setHistoryOpeningPath] = useState<string | null>(
    null,
  );
  const [runtimePlatform, setRuntimePlatform] = useState<RuntimePlatform>(() =>
    guessInitialPlatform(),
  );
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [windowFullscreen, setWindowFullscreen] = useState(false);
  const [globalShortcutRegistration, setGlobalShortcutRegistration] = useState<{
    signature: string;
    values: Record<GlobalShortcutKey, boolean | null>;
  } | null>(null);

  const canDownloadUpdate =
    updateSnapshot.state === "available" ||
    (updateSnapshot.available && updateSnapshot.state === "error");
  const canInstallUpdate = updateSnapshot.state === "readyToRestart";
  const updateStatusText = getUpdateStatusText(updateSnapshot, t);
  const updateError =
    updateActionError || updateSnapshot.error ? t("updateStatus.failed") : null;
  const isCheckingUpdate = updateSnapshot.state === "checking";
  const isDownloadingUpdate = updateSnapshot.state === "downloading";
  const shouldShowUpdateDialog =
    updateSnapshot.available &&
    updateSnapshot.latestVersion !== undefined &&
    settings.pendingUpdatePromptVersion === updateSnapshot.latestVersion &&
    settings.dismissedUpdateVersion !== updateSnapshot.latestVersion &&
    updateDialogDismissedVersion !== updateSnapshot.latestVersion &&
    (updateSnapshot.state === "available" ||
      updateSnapshot.state === "downloading" ||
      updateSnapshot.state === "readyToRestart" ||
      updateSnapshot.state === "error");
  const pendingUpdatePromptVersion = settings.pendingUpdatePromptVersion;
  const waitingForUpdatePrompt =
    Boolean(pendingUpdatePromptVersion) &&
    pendingUpdatePromptVersion !== settings.dismissedUpdateVersion &&
    pendingUpdatePromptVersion !== updateDialogDismissedVersion &&
    (updateSnapshot.state === "idle" || updateSnapshot.state === "checking");
  const customNotesDirectory = settings.newNoteDirectory.trim();
  const effectiveNotesDirectory = customNotesDirectory || defaultNotesDirectory;
  const globalShortcutRegistrationSignature = [
    settings.shortcuts.newNote,
    settings.shortcuts.restoreWindow,
    settings.shortcuts.showAllHiddenWindows,
    settings.shortcuts.toggleVisibleWindows,
  ].join("\n");
  const displayedGlobalShortcutRegistration =
    activeSection !== "shortcuts" ||
    globalShortcutRegistration?.signature !==
      globalShortcutRegistrationSignature
      ? emptyGlobalShortcutRegistration
      : globalShortcutRegistration.values;

  const updateShortcut = useCallback(
    (key: ShortcutKey, value: string) => {
      const normalized = normalizeShortcut(value);
      if (!normalized) {
        setShortcutInvalid(true);
        return;
      }

      setShortcutInvalid(false);
      updateSettings({
        shortcuts: {
          [key]: normalized,
        },
      });
    },
    [updateSettings],
  );

  useEffect(() => {
    if (activeSection !== "shortcuts") return;
    let cancelled = false;
    const signature = globalShortcutRegistrationSignature;
    const refresh = async () => {
      try {
        const snapshot = await setGlobalShortcuts({
          newNote: settings.shortcuts.newNote,
          restoreWindow: settings.shortcuts.restoreWindow,
          showAllHiddenWindows: settings.shortcuts.showAllHiddenWindows,
          toggleVisibleWindows: settings.shortcuts.toggleVisibleWindows,
        });
        if (cancelled) return;
        setGlobalShortcutRegistration({
          signature,
          values: {
            newNote: snapshot.newNote,
            restoreWindow: snapshot.restoreWindow,
            showAllHiddenWindows: snapshot.showAllHiddenWindows,
            toggleVisibleWindows: snapshot.toggleVisibleWindows,
          },
        });
      } catch {
        if (cancelled) return;
        setGlobalShortcutRegistration({
          signature,
          values: emptyGlobalShortcutRegistration,
        });
      }
    };
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [
    activeSection,
    globalShortcutRegistrationSignature,
    settings.shortcuts.newNote,
    settings.shortcuts.restoreWindow,
    settings.shortcuts.showAllHiddenWindows,
    settings.shortcuts.toggleVisibleWindows,
  ]);

  const handleLaunchAtStartup = useCallback(async () => {
    if (startupEnabled === null) return;
    const next = !startupEnabled;
    setStartupBusy(true);
    try {
      if (next) {
        await enable();
      } else {
        await disable();
      }
      setStartupError(null);
      setStartupEnabled(next);
    } catch (error) {
      setStartupError(getErrorMessage(error, t));
    } finally {
      setStartupBusy(false);
    }
  }, [startupEnabled, t]);

  const handleContextMenuIntegration = useCallback(async () => {
    if (contextMenuEnabled === null) return;
    const next = !contextMenuEnabled;
    setContextMenuBusy(true);
    try {
      const enabled = await setOpenWithPinoteEnabled(next);
      setContextMenuEnabled(enabled);
      setContextMenuError(null);
    } catch (error) {
      setContextMenuError(getErrorMessage(error, t));
    } finally {
      setContextMenuBusy(false);
    }
  }, [contextMenuEnabled, t]);

  const handleDefaultOpenIntegration = useCallback(async () => {
    if (defaultOpenEnabled === null) return;
    const next = !defaultOpenEnabled;
    setDefaultOpenBusy(true);
    try {
      const enabled = await setDefaultMarkdownOpenEnabled(next);
      setDefaultOpenEnabled(enabled);
      setDefaultOpenError(null);
    } catch (error) {
      setDefaultOpenError(getErrorMessage(error, t));
    } finally {
      setDefaultOpenBusy(false);
    }
  }, [defaultOpenEnabled, t]);

  const handleTaskbarVisibility = useCallback(
    async (retry = false) => {
      const next = retry
        ? settings.hideNoteWindowsFromTaskbar
        : !settings.hideNoteWindowsFromTaskbar;
      let saved = retry;
      setTaskbarBusy(true);
      try {
        if (!retry) {
          await saveSettings({ hideNoteWindowsFromTaskbar: next });
          saved = true;
        }
        await setNoteWindowsSkipTaskbar(next);
        setTaskbarError(null);
      } catch (error) {
        setTaskbarError(saved ? "apply" : "save");
        logError("settings", "taskbar_update_failed", error);
      } finally {
        setTaskbarBusy(false);
      }
    },
    [settings.hideNoteWindowsFromTaskbar, saveSettings],
  );

  const handleBringNotesBack = useCallback(async () => {
    setBringNotesBackBusy(true);
    setBringNotesBackError(null);
    setBringNotesBackCount(null);
    try {
      const moved = await bringNoteWindowsBackOnScreen();
      setBringNotesBackCount(moved);
    } catch (error) {
      setBringNotesBackError(getErrorMessage(error, t));
    } finally {
      setBringNotesBackBusy(false);
    }
  }, [t]);

  const handleManualUpdateCheck = useCallback(async () => {
    setUpdateBusy(true);
    setUpdateActionError(null);
    try {
      await checkForUpdates("manual");
    } catch (error) {
      setUpdateActionError(getErrorMessage(error, t));
    } finally {
      setUpdateBusy(false);
    }
  }, [t]);

  const handleDownloadUpdate = useCallback(async () => {
    setUpdateBusy(true);
    setUpdateActionError(null);
    try {
      await downloadUpdate();
    } catch (error) {
      setUpdateActionError(getErrorMessage(error, t));
    } finally {
      setUpdateBusy(false);
    }
  }, [t]);

  const handleInstallUpdate = useCallback(async () => {
    setUpdateBusy(true);
    setUpdateActionError(null);
    try {
      await installUpdate();
    } catch (error) {
      setUpdateActionError(getErrorMessage(error, t));
    } finally {
      setUpdateBusy(false);
    }
  }, [t]);

  const handleUpdateLater = useCallback(() => {
    const latestVersion = updateSnapshot.latestVersion;
    if (!latestVersion) return;
    setUpdateDialogDismissedVersion(latestVersion);
    setUpdateActionError(null);
    updateSettings({
      pendingUpdatePromptVersion: "",
      dismissedUpdateVersion: latestVersion,
    });
  }, [updateSettings, updateSnapshot.latestVersion]);

  const handleOpenRepository = useCallback(async () => {
    try {
      await openUrl(REPOSITORY_URL);
      setAboutError(null);
    } catch (error) {
      setAboutError(getErrorMessage(error, t));
    }
  }, [t]);

  const handleOpenFeedback = useCallback(async () => {
    try {
      await openUrl(feedbackUrl(REPOSITORY_URL, appVersion ?? "unknown"));
      setAboutError(null);
    } catch (error) {
      setAboutError(getErrorMessage(error, t));
    }
  }, [appVersion, t]);

  const handleExportData = useCallback(async () => {
    if (dataExportPending.current) return;
    dataExportPending.current = true;
    setDataExportBusy(true);
    setDataExportCount(null);
    setDataExportError(false);
    try {
      const result = await exportAppData();
      if (result) setDataExportCount(result.fileCount);
    } catch (error) {
      setDataExportError(true);
      logError("settings", "data_export_failed", error);
    } finally {
      dataExportPending.current = false;
      setDataExportBusy(false);
    }
  }, []);

  const handleSaveDiagnosticReport = useCallback(async () => {
    setDiagnosticBusy(true);
    setDiagnosticFileCount(null);
    setDiagnosticError(null);
    try {
      const result = await saveDiagnosticReport();
      if (!result) return;
      setDiagnosticFileCount(result.logFileCount);
    } catch (error) {
      setDiagnosticError(getErrorMessage(error, t));
    } finally {
      setDiagnosticBusy(false);
    }
  }, [t]);

  const handleChooseNotesDirectory = useCallback(async () => {
    setNotesDirectoryBusy(true);
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: effectiveNotesDirectory || undefined,
      });
      const selectedPath = Array.isArray(selected) ? selected[0] : selected;
      if (typeof selectedPath !== "string" || !selectedPath.trim()) return;
      await saveSettings({ newNoteDirectory: selectedPath.trim() });
      setNotesDirectoryError(null);
    } catch (error) {
      setNotesDirectoryError(getErrorMessage(error, t));
    } finally {
      setNotesDirectoryBusy(false);
    }
  }, [effectiveNotesDirectory, t, saveSettings]);

  const handleOpenNotesDirectory = useCallback(async () => {
    const targetDirectory = effectiveNotesDirectory.trim();
    if (!targetDirectory) return;
    setNotesDirectoryBusy(true);
    try {
      if (!customNotesDirectory) {
        const directoryExists = await exists(targetDirectory);
        if (!directoryExists) {
          await mkdir(targetDirectory, { recursive: true });
        }
      }
      await openPath(targetDirectory);
      setNotesDirectoryError(null);
    } catch (error) {
      setNotesDirectoryError(getErrorMessage(error, t));
    } finally {
      setNotesDirectoryBusy(false);
    }
  }, [customNotesDirectory, effectiveNotesDirectory, t]);

  const handleOpenHistoryItem = useCallback(
    async (item: NoteHistorySearchResult) => {
      const notePath = item.notePath.trim();
      if (!notePath) return;
      setHistoryOpeningPath(notePath);
      try {
        await openNoteWindow({
          notePath,
          visibility: "visible",
          focus: true,
        });
        setHistoryError(null);
        setHistoryRequest((current) => ({ ...current }));
      } catch (error) {
        setHistoryError(getErrorMessage(error, t));
      } finally {
        setHistoryOpeningPath(null);
      }
    },
    [t],
  );

  useEffect(() => {
    let active = true;
    isEnabled()
      .then((enabled) => {
        if (!active) return;
        setStartupEnabled(enabled);
      })
      .catch((error) => {
        if (!active) return;
        setStartupError(getErrorMessage(error, t));
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    if (runtimePlatform !== "windows") return;
    let active = true;
    getOpenWithPinoteEnabled()
      .then((enabled) => {
        if (!active) return;
        setContextMenuEnabled(enabled);
      })
      .catch((error) => {
        if (!active) return;
        setContextMenuError(getErrorMessage(error, t));
      });
    return () => {
      active = false;
    };
  }, [runtimePlatform, t]);

  useEffect(() => {
    if (runtimePlatform !== "windows") return;
    let active = true;
    getDefaultMarkdownOpenEnabled()
      .then((enabled) => {
        if (!active) return;
        setDefaultOpenEnabled(enabled);
      })
      .catch((error) => {
        if (!active) return;
        setDefaultOpenError(getErrorMessage(error, t));
      });
    return () => {
      active = false;
    };
  }, [runtimePlatform, t]);

  useEffect(() => {
    let active = true;
    resolveDefaultNotesDirectory()
      .then((directory) => {
        if (!active) return;
        setDefaultNotesDirectory(directory);
      })
      .catch((error) => {
        if (!active) return;
        setNotesDirectoryError(getErrorMessage(error, t));
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    if (activeSection !== "history") return;
    let active = true;
    setHistoryLoading(true);
    const timer = window.setTimeout(() => {
      searchNoteHistory(historyRequest.query)
        .then((snapshot) => {
          if (!active) return;
          setHistorySearch(snapshot);
          setHistoryError(null);
        })
        .catch((error) => {
          if (!active) return;
          setHistoryError(getErrorMessage(error, t));
        })
        .finally(() => {
          if (!active) return;
          setHistoryLoading(false);
        });
    }, HISTORY_SEARCH_DEBOUNCE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeSection, historyRequest, t]);

  useEffect(() => {
    return subscribeUpdateState((next) => {
      setUpdateSnapshot(next);
    });
  }, []);

  useEffect(() => {
    void getLegacyNoteCount()
      .then(setLegacyNoteCount)
      .catch((error) => {
        logError("settings", "legacy_note_count_failed", error);
      });
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void settingsWindow
      .listen<{ section: string }>("settings-section-requested", (event) => {
        if (disposed) return;
        const section = event.payload.section;
        if (!settingsSections.has(section as SettingsSection)) return;
        setActiveSection(section as SettingsSection);
      })
      .then((handler) => {
        if (disposed) {
          handler();
          return;
        }
        unlisten = handler;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [settingsWindow]);

  useEffect(() => {
    const pendingVersion = settings.pendingUpdatePromptVersion;
    if (!pendingVersion) return;
    if (pendingUpdateCheckVersionRef.current === pendingVersion) return;
    if (
      updateSnapshot.state === "checking" ||
      updateSnapshot.state === "downloading" ||
      updateSnapshot.state === "readyToRestart"
    ) {
      return;
    }
    if (
      updateSnapshot.available &&
      updateSnapshot.latestVersion === pendingVersion
    )
      return;
    pendingUpdateCheckVersionRef.current = pendingVersion;
    checkForUpdates("silent").catch(() => {});
  }, [
    settings.pendingUpdatePromptVersion,
    updateSnapshot.available,
    updateSnapshot.latestVersion,
    updateSnapshot.state,
  ]);

  useEffect(() => {
    if (!settings.lastUpdateCheckAt && updateSnapshot.state === "idle") {
      checkForUpdates("silent").catch(() => {});
    }
  }, [settings.lastUpdateCheckAt, updateSnapshot.state]);

  useEffect(() => {
    if (!updateSnapshot.lastCheckedAt) return;
    if (settings.lastUpdateCheckAt === updateSnapshot.lastCheckedAt) return;
    updateSettings({ lastUpdateCheckAt: updateSnapshot.lastCheckedAt });
  }, [
    settings.lastUpdateCheckAt,
    updateSettings,
    updateSnapshot.lastCheckedAt,
  ]);

  useEffect(() => {
    let active = true;
    getVersion()
      .then((version) => {
        if (!active) return;
        setAppVersion(version);
      })
      .catch(() => {
        if (!active) return;
        setAppVersion("");
      });
    return () => {
      active = false;
    };
  }, []);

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

  const sectionContent =
    activeSection === "appearance" ? (
      <AppearanceSection
        settings={settings}
        runtimePlatform={runtimePlatform}
        updateSettings={updateSettings}
      />
    ) : activeSection === "window" ? (
      <WindowSection
        settings={settings}
        taskbarBusy={taskbarBusy}
        taskbarError={
          taskbarError === "apply"
            ? t("window.taskbar.applyFailed")
            : taskbarError === "save"
              ? t("errors.saveSettings")
              : null
        }
        onRetryTaskbarVisibility={
          taskbarError === "apply"
            ? () => handleTaskbarVisibility(true)
            : undefined
        }
        bringNotesBackBusy={bringNotesBackBusy}
        bringNotesBackError={bringNotesBackError}
        bringNotesBackResult={
          bringNotesBackCount === null
            ? null
            : bringNotesBackCount > 0
              ? t("window.lostNotes.moved", { count: bringNotesBackCount })
              : t("window.lostNotes.allVisible")
        }
        onTaskbarVisibility={handleTaskbarVisibility}
        onBringNotesBack={handleBringNotesBack}
      />
    ) : activeSection === "preferences" ? (
      <PreferencesSection
        settings={settings}
        runtimePlatform={runtimePlatform}
        defaultNotesDirectory={defaultNotesDirectory}
        effectiveNotesDirectory={effectiveNotesDirectory}
        notesDirectoryBusy={notesDirectoryBusy}
        notesDirectoryError={notesDirectoryError}
        startupBusy={startupBusy}
        startupEnabled={startupEnabled}
        startupError={startupError}
        contextMenuEnabled={contextMenuEnabled}
        contextMenuBusy={contextMenuBusy}
        contextMenuError={contextMenuError}
        defaultOpenEnabled={defaultOpenEnabled}
        defaultOpenBusy={defaultOpenBusy}
        defaultOpenError={defaultOpenError}
        saveSettings={saveSettings}
        updateSettings={updateSettings}
        setNotesDirectoryError={setNotesDirectoryError}
        onChooseNotesDirectory={handleChooseNotesDirectory}
        onOpenNotesDirectory={handleOpenNotesDirectory}
        onLaunchAtStartup={handleLaunchAtStartup}
        onContextMenuIntegration={handleContextMenuIntegration}
        onDefaultOpenIntegration={handleDefaultOpenIntegration}
      />
    ) : activeSection === "history" ? (
      <HistorySection
        historyQuery={historyRequest.query}
        historyLoading={historyLoading}
        historyResults={historySearch.results}
        historyTotal={historySearch.total}
        historyOpeningPath={historyOpeningPath}
        historyError={historyError}
        setHistoryQuery={(query) => setHistoryRequest({ query })}
        onOpenHistoryItem={handleOpenHistoryItem}
        onDeleted={(paths) => {
          const deleted = new Set(paths);
          setHistorySearch((current) => ({
            results: current.results.filter(
              (item) => !deleted.has(item.notePath),
            ),
            total: current.total - deleted.size,
          }));
          setHistoryRequest((current) => ({ ...current }));
        }}
        formatDateTime={(value) =>
          formatDateTime(value, i18n.resolvedLanguage ?? "en-US")
        }
        editorFontFamily={settings.editorFontFamily}
        editorFontSize={settings.editorFontSize}
        editorLineHeight={settings.editorLineHeight}
        editorFontWeight={settings.editorFontWeight}
      />
    ) : activeSection === "shortcuts" ? (
      <ShortcutsSection
        settings={settings}
        runtimePlatform={runtimePlatform}
        shortcutError={shortcutInvalid ? t("errors.invalidShortcut") : null}
        globalShortcutRegistration={displayedGlobalShortcutRegistration}
        updateShortcut={updateShortcut}
        updateSettings={updateSettings}
      />
    ) : activeSection === "contextMenu" ? (
      <ContextMenuSection settings={settings} updateSettings={updateSettings} />
    ) : activeSection === "changelog" ? (
      <ChangelogSection appVersion={appVersion} />
    ) : (
      <AboutSection
        appVersion={
          appVersion === null
            ? t("common.loading")
            : appVersion || t("common.unknown")
        }
        updateBusy={updateBusy}
        isCheckingUpdate={isCheckingUpdate}
        isDownloadingUpdate={isDownloadingUpdate}
        updateStatusText={updateStatusText}
        updateSnapshot={updateSnapshot}
        canDownloadUpdate={canDownloadUpdate}
        canInstallUpdate={canInstallUpdate}
        settings={settings}
        updateError={updateError}
        aboutError={aboutError}
        dataExportBusy={dataExportBusy}
        dataExportMessage={
          dataExportCount === null
            ? null
            : t("dataExport.saved", { count: dataExportCount })
        }
        dataExportError={dataExportError ? t("dataExport.failed") : null}
        onExportData={handleExportData}
        diagnosticBusy={diagnosticBusy}
        diagnosticMessage={
          diagnosticFileCount === null
            ? null
            : t("diagnostics.saved", { count: diagnosticFileCount })
        }
        diagnosticError={diagnosticError}
        repositoryUrl={REPOSITORY_URL}
        formatDateTime={(value) =>
          formatDateTime(value, i18n.resolvedLanguage ?? "en-US")
        }
        onManualUpdateCheck={handleManualUpdateCheck}
        onDownloadUpdate={handleDownloadUpdate}
        onInstallUpdate={handleInstallUpdate}
        onOpenRepository={handleOpenRepository}
        onOpenFeedback={handleOpenFeedback}
        onSaveDiagnosticReport={handleSaveDiagnosticReport}
      />
    );

  const syncWindowChromeState = useCallback(async () => {
    const [maximized, fullscreen] = await Promise.all([
      settingsWindow.isMaximized(),
      settingsWindow.isFullscreen(),
    ]);
    setWindowMaximized(maximized);
    setWindowFullscreen(fullscreen);
  }, [settingsWindow]);

  useEffect(() => {
    let active = true;
    void syncWindowChromeState().catch(() => {});
    const unlisten = settingsWindow
      .onResized(() => {
        if (!active) return;
        void syncWindowChromeState().catch(() => {});
      })
      .catch(() => undefined);
    return () => {
      active = false;
      void unlisten.then((dispose) => dispose?.());
    };
  }, [settingsWindow, syncWindowChromeState]);

  const handleMinimizeWindow = useCallback(() => {
    void settingsWindow.minimize().catch((error) => {
      logError("settings", "minimize_window_failed", error);
    });
  }, [settingsWindow]);

  const handleToggleMaximizeWindow = useCallback(() => {
    void settingsWindow
      .toggleMaximize()
      .then(() => syncWindowChromeState())
      .catch((error) => {
        logError("settings", "toggle_maximize_window_failed", error);
      });
  }, [settingsWindow, syncWindowChromeState]);

  const handleCloseWindow = useCallback(() => {
    void settingsWindow.close().catch((error) => {
      logError("settings", "close_window_failed", error);
    });
  }, [settingsWindow]);

  return (
    <div
      className={cn(
        "pinote-settings relative flex h-screen flex-col bg-background text-foreground",
        runtimePlatform === "other" &&
          !windowMaximized &&
          !windowFullscreen &&
          "border border-border",
      )}
      onContextMenuCapture={(event) => event.preventDefault()}
    >
      <div className="flex min-h-0 flex-1">
        <SettingsSidebar
          activeSection={activeSection}
          appVersion={appVersion}
          macTrafficLightInset={
            runtimePlatform === "macos" && !windowFullscreen
          }
          onSelect={setActiveSection}
        />

        <div className="relative flex min-w-0 flex-1 flex-col">
          {runtimePlatform === "macos" ? (
            <div
              data-tauri-drag-region
              className="absolute inset-x-0 top-0 z-10 h-4"
            />
          ) : (
            <div className="flex h-8 shrink-0 items-center">
              <div data-tauri-drag-region className="h-full min-w-0 flex-1" />
              <SettingsWindowControls
                platform={runtimePlatform}
                maximized={windowMaximized}
                onMinimize={handleMinimizeWindow}
                onToggleMaximize={handleToggleMaximizeWindow}
                onClose={handleCloseWindow}
              />
            </div>
          )}

          <main
            className={cn(
              "pinote-scrollbar min-w-0 flex-1 overflow-y-auto px-5 pb-4",
              runtimePlatform === "macos" ? "pt-4" : "pt-1",
            )}
          >
            {sectionContent}
          </main>
        </div>
      </div>

      <AlertDialog
        open={settingsError}
        title={t("errors.saveSettings")}
        cancelLabel={t("common.close")}
        returnFocusRef={settingsErrorFocusRef}
        onClose={() => setSettingsError(false)}
      />

      {shouldShowUpdateDialog ? (
        <UpdateDialog
          snapshot={updateSnapshot}
          busy={updateBusy}
          error={updateError}
          onDownload={handleDownloadUpdate}
          onInstall={handleInstallUpdate}
          onLater={handleUpdateLater}
        />
      ) : null}

      {legacyNoteCount > 0 ? (
        <LegacyNotesDialog
          open={!shouldShowUpdateDialog && !waitingForUpdatePrompt}
          count={legacyNoteCount}
          onDone={() => setLegacyNoteCount(0)}
        />
      ) : null}
    </div>
  );
}
