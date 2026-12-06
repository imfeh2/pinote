import type { Window as TauriWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useState } from "react";
import { logError } from "@/lib/logger";

export function useSettingsWindowChrome(settingsWindow: TauriWindow) {
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [windowFullscreen, setWindowFullscreen] = useState(false);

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

  return {
    windowMaximized,
    windowFullscreen,
    handleMinimizeWindow,
    handleToggleMaximizeWindow,
    handleCloseWindow,
  };
}
