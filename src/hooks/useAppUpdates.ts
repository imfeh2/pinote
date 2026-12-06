import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  subscribeUpdateState,
  type UpdateSnapshot,
} from "@/lib/updater";
import type { Settings } from "@/stores/settings";
import type { SettingsPatch } from "@/stores/settingsStore";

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

export function useAppUpdates({
  settings,
  updateSettings,
  t,
}: {
  settings: Pick<
    Settings,
    | "pendingUpdatePromptVersion"
    | "dismissedUpdateVersion"
    | "lastUpdateCheckAt"
  >;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
  t: TFunction<"settings">;
}) {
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

  const handleManualUpdateCheck = useCallback(async () => {
    setUpdateBusy(true);
    setUpdateActionError(null);
    try {
      await checkForUpdates("manual");
    } catch {
      setUpdateActionError(t("errors.unknown"));
    } finally {
      setUpdateBusy(false);
    }
  }, [t]);

  const handleDownloadUpdate = useCallback(async () => {
    setUpdateBusy(true);
    setUpdateActionError(null);
    try {
      await downloadUpdate();
    } catch {
      setUpdateActionError(t("errors.unknown"));
    } finally {
      setUpdateBusy(false);
    }
  }, [t]);

  const handleInstallUpdate = useCallback(async () => {
    setUpdateBusy(true);
    setUpdateActionError(null);
    try {
      await installUpdate();
    } catch {
      setUpdateActionError(t("errors.unknown"));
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

  useEffect(() => {
    return subscribeUpdateState((next) => {
      setUpdateSnapshot(next);
    });
  }, []);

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
    ) {
      return;
    }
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

  return {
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
  };
}
