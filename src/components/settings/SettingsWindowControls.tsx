import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { getPlatformCapabilities } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { type RuntimePlatform, showWindowsSnapOverlay } from "@/lib/windowApi";

const WINDOWS_SNAP_HOVER_MS = 500;

interface SettingsWindowControlsProps {
  platform: RuntimePlatform;
  maximized: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

export function SettingsWindowControls({
  platform,
  maximized,
  onMinimize,
  onToggleMaximize,
  onClose,
}: SettingsWindowControlsProps) {
  const { t } = useTranslation("settings");
  const snapTimerRef = useRef<number | null>(null);

  const clearSnapTimer = () => {
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
    };
  }, []);

  const capabilities = getPlatformCapabilities(platform);
  if (capabilities.usesNativeOverlayTitleBar) return null;

  const isWindows = capabilities.supportsWindowsSnapOverlay;
  const maximizeLabel = maximized
    ? t("windowControls.restore")
    : t("windowControls.maximize");

  const handleMaximizeMouseEnter = () => {
    if (!isWindows) return;
    clearSnapTimer();
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null;
      void showWindowsSnapOverlay().catch(() => {});
    }, WINDOWS_SNAP_HOVER_MS);
  };

  const buttonClassName = isWindows
    ? "flex h-full w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
    : "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

  const closeClassName = isWindows
    ? "hover:bg-[#c42b1c] hover:text-white"
    : "hover:bg-destructive/15 hover:text-destructive";

  return (
    <div
      className={cn(
        "flex shrink-0 items-center",
        isWindows ? "h-full" : "gap-1 pr-2",
      )}
    >
      <button
        type="button"
        aria-label={t("windowControls.minimize")}
        onClick={onMinimize}
        className={buttonClassName}
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={maximizeLabel}
        onClick={() => {
          clearSnapTimer();
          onToggleMaximize();
        }}
        onMouseEnter={handleMaximizeMouseEnter}
        onMouseLeave={clearSnapTimer}
        className={buttonClassName}
      >
        {maximized ? (
          <Copy
            className="h-3 w-3 -scale-x-100"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : (
          <Square className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
      <button
        type="button"
        aria-label={t("windowControls.close")}
        onClick={onClose}
        className={cn(buttonClassName, closeClassName)}
      >
        <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
