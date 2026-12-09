import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { exists, mkdir } from "@tauri-apps/plugin-fs";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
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
import { useAppUpdates } from "@/hooks/useAppUpdates";
import { useInterfaceFont } from "@/hooks/useInterfaceFont";
import { useNoteHistorySearch } from "@/hooks/useNoteHistorySearch";
import { useSettings } from "@/hooks/useSettings";
import { useSettingsWindowChrome } from "@/hooks/useSettingsWindowChrome";
import { useSystemIntegrations } from "@/hooks/useSystemIntegrations";
import { useTheme } from "@/hooks/useTheme";
import { exportAppData } from "@/lib/dataExport";
import { saveDiagnosticReport } from "@/lib/diagnostics";
import { feedbackUrl } from "@/lib/feedback";
import { getLegacyNoteCount } from "@/lib/legacyNotes";
import { logError } from "@/lib/logger";
import { resolveDefaultNotesDirectory } from "@/lib/notes";
import {
  getPlatformCapabilities,
  useResolvedRuntimePlatform,
} from "@/lib/platform";
import { normalizeShortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import {
  bringNoteWindowsBackOnScreen,
  setGlobalShortcuts,
  setNoteWindowsSkipTaskbar,
} from "@/lib/windowApi";

import type { SettingsPatch } from "@/stores/settingsStore";

const REPOSITORY_URL = "https://github.com/imfeh2/pinote";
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
  const unknownErrorMessage = t("errors.unknown");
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
  const runtimePlatform = useResolvedRuntimePlatform();
  const platformCapabilities = useMemo(
    () => getPlatformCapabilities(runtimePlatform),
    [runtimePlatform],
  );
  const [globalShortcutRegistration, setGlobalShortcutRegistration] = useState<{
    signature: string;
    values: Record<GlobalShortcutKey, boolean | null>;
  } | null>(null);

  const {
    windowMaximized,
    windowFullscreen,
    handleMinimizeWindow,
    handleToggleMaximizeWindow,
    handleCloseWindow,
  } = useSettingsWindowChrome(settingsWindow);

  const {
    startupEnabled,
    startupBusy,
    startupError,
    contextMenuEnabled,
    contextMenuBusy,
    contextMenuError,
    defaultOpenEnabled,
    defaultOpenBusy,
    defaultOpenError,
    handleLaunchAtStartup,
    handleContextMenuIntegration,
    handleDefaultOpenIntegration,
  } = useSystemIntegrations({
    hasWindowsShellIntegration: platformCapabilities.hasWindowsShellIntegration,
    unknownErrorMessage,
  });

  const {
    historyQuery,
    historyLoading,
    historyError,
    historyResults,
    historyTotal,
    historyOpeningPath,
    setHistoryQuery,
    handleOpenHistoryItem,
    handleHistoryDeleted,
  } = useNoteHistorySearch({
    active: activeSection === "history",
    unknownErrorMessage,
  });

  const {
    updateBusy,
    updateSnapshot,
    canDownloadUpdate,
    canInstallUpdate,
    updateStatusText,
    updateError,
    isCheckingUpdate,
    isDownloadingUpdate,
    shouldShowUpdateDialog,
    waitingForUpdatePrompt,
    handleManualUpdateCheck,
    handleDownloadUpdate,
    handleInstallUpdate,
    handleUpdateLater,
  } = useAppUpdates({
    settings,
    updateSettings,
    t,
  });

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
    } catch {
      setBringNotesBackError(unknownErrorMessage);
    } finally {
      setBringNotesBackBusy(false);
    }
  }, [unknownErrorMessage]);

  const handleOpenRepository = useCallback(async () => {
    try {
      await openUrl(REPOSITORY_URL);
      setAboutError(null);
    } catch {
      setAboutError(unknownErrorMessage);
    }
  }, [unknownErrorMessage]);

  const handleOpenFeedback = useCallback(async () => {
    try {
      await openUrl(feedbackUrl(REPOSITORY_URL, appVersion ?? "unknown"));
      setAboutError(null);
    } catch {
      setAboutError(unknownErrorMessage);
    }
  }, [appVersion, unknownErrorMessage]);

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
    } catch {
      setDiagnosticError(unknownErrorMessage);
    } finally {
      setDiagnosticBusy(false);
    }
  }, [unknownErrorMessage]);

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
    } catch {
      setNotesDirectoryError(unknownErrorMessage);
    } finally {
      setNotesDirectoryBusy(false);
    }
  }, [effectiveNotesDirectory, unknownErrorMessage, saveSettings]);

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
    } catch {
      setNotesDirectoryError(unknownErrorMessage);
    } finally {
      setNotesDirectoryBusy(false);
    }
  }, [customNotesDirectory, effectiveNotesDirectory, unknownErrorMessage]);

  useEffect(() => {
    let active = true;
    resolveDefaultNotesDirectory()
      .then((directory) => {
        if (!active) return;
        setDefaultNotesDirectory(directory);
      })
      .catch(() => {
        if (!active) return;
        setNotesDirectoryError(unknownErrorMessage);
      });
    return () => {
      active = false;
    };
  }, [unknownErrorMessage]);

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
        updateSettings={updateSettings}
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
        historyQuery={historyQuery}
        historyLoading={historyLoading}
        historyResults={historyResults}
        historyTotal={historyTotal}
        historyOpeningPath={historyOpeningPath}
        historyError={historyError}
        setHistoryQuery={setHistoryQuery}
        onOpenHistoryItem={handleOpenHistoryItem}
        onDeleted={handleHistoryDeleted}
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

  return (
    <div
      className={cn(
        "pinote-settings relative flex h-screen flex-col bg-background text-foreground",
        platformCapabilities.showsWindowBorderWhenUnmaximized &&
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
            platformCapabilities.usesNativeOverlayTitleBar && !windowFullscreen
          }
          onSelect={setActiveSection}
        />

        <div className="relative flex min-w-0 flex-1 flex-col">
          {platformCapabilities.usesNativeOverlayTitleBar ? (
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
              platformCapabilities.usesNativeOverlayTitleBar ? "pt-4" : "pt-1",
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
