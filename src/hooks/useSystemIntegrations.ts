import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { useCallback, useEffect, useState } from "react";
import {
  getDefaultMarkdownOpenEnabled,
  getOpenWithPinoteEnabled,
  setDefaultMarkdownOpenEnabled,
  setOpenWithPinoteEnabled,
} from "@/lib/windowApi";

export function useSystemIntegrations({
  hasWindowsShellIntegration,
  unknownErrorMessage,
}: {
  hasWindowsShellIntegration: boolean;
  unknownErrorMessage: string;
}) {
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupBusy, setStartupBusy] = useState(false);
  const [startupEnabled, setStartupEnabled] = useState<boolean | null>(null);
  const [contextMenuEnabled, setContextMenuEnabled] = useState<boolean | null>(
    null,
  );
  const [contextMenuBusy, setContextMenuBusy] = useState(false);
  const [contextMenuError, setContextMenuError] = useState<string | null>(null);
  const [defaultOpenEnabled, setDefaultOpenEnabled] = useState<boolean | null>(
    null,
  );
  const [defaultOpenBusy, setDefaultOpenBusy] = useState(false);
  const [defaultOpenError, setDefaultOpenError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    isEnabled()
      .then((enabled) => {
        if (!active) return;
        setStartupEnabled(enabled);
      })
      .catch(() => {
        if (!active) return;
        setStartupError(unknownErrorMessage);
      });
    return () => {
      active = false;
    };
  }, [unknownErrorMessage]);

  useEffect(() => {
    if (!hasWindowsShellIntegration) return;
    let active = true;
    getOpenWithPinoteEnabled()
      .then((enabled) => {
        if (!active) return;
        setContextMenuEnabled(enabled);
      })
      .catch(() => {
        if (!active) return;
        setContextMenuError(unknownErrorMessage);
      });
    return () => {
      active = false;
    };
  }, [hasWindowsShellIntegration, unknownErrorMessage]);

  useEffect(() => {
    if (!hasWindowsShellIntegration) return;
    let active = true;
    getDefaultMarkdownOpenEnabled()
      .then((enabled) => {
        if (!active) return;
        setDefaultOpenEnabled(enabled);
      })
      .catch(() => {
        if (!active) return;
        setDefaultOpenError(unknownErrorMessage);
      });
    return () => {
      active = false;
    };
  }, [hasWindowsShellIntegration, unknownErrorMessage]);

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
    } catch {
      setStartupError(unknownErrorMessage);
    } finally {
      setStartupBusy(false);
    }
  }, [startupEnabled, unknownErrorMessage]);

  const handleContextMenuIntegration = useCallback(async () => {
    if (contextMenuEnabled === null) return;
    const next = !contextMenuEnabled;
    setContextMenuBusy(true);
    try {
      const enabled = await setOpenWithPinoteEnabled(next);
      setContextMenuEnabled(enabled);
      setContextMenuError(null);
    } catch {
      setContextMenuError(unknownErrorMessage);
    } finally {
      setContextMenuBusy(false);
    }
  }, [contextMenuEnabled, unknownErrorMessage]);

  const handleDefaultOpenIntegration = useCallback(async () => {
    if (defaultOpenEnabled === null) return;
    const next = !defaultOpenEnabled;
    setDefaultOpenBusy(true);
    try {
      const enabled = await setDefaultMarkdownOpenEnabled(next);
      setDefaultOpenEnabled(enabled);
      setDefaultOpenError(null);
    } catch {
      setDefaultOpenError(unknownErrorMessage);
    } finally {
      setDefaultOpenBusy(false);
    }
  }, [defaultOpenEnabled, unknownErrorMessage]);

  return {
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
  };
}
