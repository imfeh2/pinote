import { Info, Move } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/Button";
import { SettingsFieldRow } from "@/components/settings/SettingsFieldRow";
import { SettingsNumberInput } from "@/components/settings/SettingsNumberInput";
import { SettingsSwitch } from "@/components/settings/SettingsSwitch";
import { Tooltip } from "@/components/Tooltip";
import { cn } from "@/lib/utils";
import type { NewNotePosition, Settings } from "@/stores/settings";
import type { SettingsPatch } from "@/stores/settingsStore";

const newNotePositionOptions: Array<{
  value: NewNotePosition;
  labelKey: string;
}> = [
  { value: "center", labelKey: "window.newNote.positionOptions.center" },
  { value: "cursor", labelKey: "window.newNote.positionOptions.cursor" },
];

interface WindowSectionProps {
  settings: Settings;
  taskbarBusy: boolean;
  taskbarError: string | null;
  bringNotesBackBusy: boolean;
  bringNotesBackError: string | null;
  bringNotesBackResult: string | null;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
  onTaskbarVisibility: () => Promise<void>;
  onRetryTaskbarVisibility?: () => Promise<void>;
  onBringNotesBack: () => Promise<void>;
}

export function WindowSection({
  settings,
  taskbarBusy,
  taskbarError,
  bringNotesBackBusy,
  bringNotesBackError,
  bringNotesBackResult,
  updateSettings,
  onTaskbarVisibility,
  onRetryTaskbarVisibility,
  onBringNotesBack,
}: WindowSectionProps) {
  const { t } = useTranslation("settings");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
        <div className="text-xs font-medium text-muted-foreground">
          {t("window.newNote.label")}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {t("window.newNote.position")}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {newNotePositionOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={settings.newNotePosition === option.value}
                onClick={() => {
                  void updateSettings({ newNotePosition: option.value });
                }}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                  settings.newNotePosition === option.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-accent",
                )}
              >
                {t(option.labelKey)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {t("window.newNote.alwaysOnTop")}
          </div>
          <SettingsSwitch
            checked={settings.newNoteAlwaysOnTop}
            label={t("window.newNote.alwaysOnTop")}
            onCheckedChange={(checked) => {
              void updateSettings({ newNoteAlwaysOnTop: checked });
            }}
          />
        </div>

        <SettingsFieldRow count={3}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("window.newNote.width")}
            </div>
            <SettingsNumberInput
              value={settings.newNoteWidth}
              min={1}
              step={20}
              suffix="px"
              label={t("window.newNote.width")}
              onValueChange={(newNoteWidth) => updateSettings({ newNoteWidth })}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("window.newNote.height")}
            </div>
            <SettingsNumberInput
              value={settings.newNoteHeight}
              min={1}
              step={20}
              suffix="px"
              label={t("window.newNote.height")}
              onValueChange={(newNoteHeight) =>
                updateSettings({ newNoteHeight })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("window.newNote.opacity")}
            </div>
            <SettingsNumberInput
              value={Math.round(settings.newNoteOpacity * 100)}
              min={0}
              max={100}
              step={5}
              suffix="%"
              label={t("window.newNote.opacity")}
              onValueChange={(value) =>
                updateSettings({ newNoteOpacity: Math.round(value) / 100 })
              }
            />
          </div>
        </SettingsFieldRow>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t("window.newNote.followFocused")}
            <Tooltip content={t("window.newNote.followFocusedHint")}>
              <button
                type="button"
                aria-label={t("window.newNote.followFocusedHint")}
                className="rounded text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
          <SettingsSwitch
            checked={settings.newNoteFollowFocused}
            label={t("window.newNote.followFocused")}
            onCheckedChange={(checked) => {
              void updateSettings({ newNoteFollowFocused: checked });
            }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between rounded-md border border-border bg-background/60 p-3">
        <div className="flex flex-col gap-1">
          <div className="text-xs font-medium text-muted-foreground">
            {t("window.taskbar.label")}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t("window.taskbar.description")}
          </div>
        </div>
        <SettingsSwitch
          checked={settings.hideNoteWindowsFromTaskbar}
          label={t("window.taskbar.label")}
          disabled={taskbarBusy}
          onCheckedChange={() => {
            void onTaskbarVisibility();
          }}
        />
      </div>

      {taskbarError ? (
        <div
          role="alert"
          className="flex items-center gap-2 text-xs text-destructive"
        >
          <span>{taskbarError}</span>
          {onRetryTaskbarVisibility ? (
            <Button
              disabled={taskbarBusy}
              onClick={() => void onRetryTaskbarVisibility()}
            >
              {t("common.retry")}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between rounded-md border border-border bg-background/60 p-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="text-xs font-medium text-muted-foreground">
            {t("window.lostNotes.label")}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t("window.lostNotes.description")}
          </div>
          {bringNotesBackResult && (
            <div className="text-[11px] text-muted-foreground">
              {bringNotesBackResult}
            </div>
          )}
          {bringNotesBackError && (
            <div className="text-[11px] text-destructive">
              {bringNotesBackError}
            </div>
          )}
        </div>
        <Button
          disabled={bringNotesBackBusy}
          onClick={() => void onBringNotesBack()}
          className="inline-flex shrink-0 items-center gap-1.5 bg-background px-2 text-muted-foreground transition-colors"
        >
          <Move className="h-3.5 w-3.5" />
          {bringNotesBackBusy
            ? t("window.lostNotes.moving")
            : t("window.lostNotes.action")}
        </Button>
      </div>
    </div>
  );
}
