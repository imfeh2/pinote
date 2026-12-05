import { useTranslation } from "react-i18next";
import { FontFamilySetting } from "@/components/settings/FontFamilySetting";
import { SettingsFieldRow } from "@/components/settings/SettingsFieldRow";
import { SettingsNumberInput } from "@/components/settings/SettingsNumberInput";
import { SettingsSwitch } from "@/components/settings/SettingsSwitch";
import {
  macosGlassEffectOptions,
  themeOptions,
  windowsGlassEffectOptions,
} from "@/components/settings/shared";
import type { LanguagePreference } from "@/i18n/locale";
import { getPlatformCapabilities } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { RuntimePlatform } from "@/lib/windowApi";
import type { Settings } from "@/stores/settings";
import type { SettingsPatch } from "@/stores/settingsStore";

const languageOptions: Array<{ value: LanguagePreference; labelKey: string }> =
  [
    { value: "system", labelKey: "appearance.language.options.system" },
    { value: "en-US", labelKey: "appearance.language.options.enUS" },
    { value: "zh-CN", labelKey: "appearance.language.options.zhCN" },
  ];

interface AppearanceSectionProps {
  settings: Settings;
  runtimePlatform: RuntimePlatform;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
}

export function AppearanceSection({
  settings,
  runtimePlatform,
  updateSettings,
}: AppearanceSectionProps) {
  const { t } = useTranslation("settings");
  const { glassEffectMode } = getPlatformCapabilities(runtimePlatform);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-md border border-border bg-background/60 p-3">
        <div className="text-xs font-medium text-muted-foreground">
          {t("appearance.language.label")}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {languageOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateSettings({ language: option.value })}
              className={cn(
                "rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                settings.language === option.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-accent",
              )}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-md border border-border bg-background/60 p-3">
        <div className="text-xs font-medium text-muted-foreground">
          {t("appearance.theme.label")}
        </div>
        <div className="flex items-center gap-2">
          {themeOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateSettings({ theme: option.value })}
              className={cn(
                "flex-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                settings.theme === option.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-accent",
              )}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {glassEffectMode !== "none" && (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
          <div className="text-xs font-medium text-muted-foreground">
            {t("appearance.glass.label")}
          </div>
          {glassEffectMode === "windows" ? (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                {windowsGlassEffectOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() =>
                      updateSettings({ noteGlassEffectWindows: option.value })
                    }
                    className={cn(
                      "rounded-md border px-2 py-1.5 text-left text-xs font-medium transition-colors",
                      settings.noteGlassEffectWindows === option.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-accent",
                    )}
                  >
                    <span className="block">{t(option.labelKey)}</span>
                    <span
                      className={cn(
                        "block text-[10px] font-normal leading-tight",
                        settings.noteGlassEffectWindows === option.value
                          ? "text-primary-foreground/70"
                          : "text-muted-foreground/80",
                      )}
                    >
                      {t(option.descriptionKey)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {macosGlassEffectOptions.map((option) => (
                <button
                  key={option.value ? "blur" : "none"}
                  type="button"
                  onClick={() =>
                    updateSettings({ noteGlassEffectMacos: option.value })
                  }
                  className={cn(
                    "rounded-md border px-2 py-1.5 text-left text-xs font-medium transition-colors",
                    settings.noteGlassEffectMacos === option.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-accent",
                  )}
                >
                  <span className="block">{t(option.labelKey)}</span>
                  <span
                    className={cn(
                      "block text-[10px] font-normal leading-tight",
                      settings.noteGlassEffectMacos === option.value
                        ? "text-primary-foreground/70"
                        : "text-muted-foreground/80",
                    )}
                  >
                    {t(option.descriptionKey)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
        <div className="text-xs font-medium text-muted-foreground">
          {t("appearance.typography.label")}
        </div>

        <FontFamilySetting
          families={settings.editorFontFamily}
          fontSize={settings.editorFontSize}
          lineHeight={settings.editorLineHeight}
          fontWeight={settings.editorFontWeight}
          onChange={(editorFontFamily) => updateSettings({ editorFontFamily })}
        />

        <SettingsFieldRow count={3}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("appearance.typography.fontSize")}
            </div>
            <SettingsNumberInput
              value={settings.editorFontSize}
              min={1}
              step={1}
              suffix="px"
              label={t("appearance.typography.fontSize")}
              onValueChange={(editorFontSize) =>
                updateSettings({ editorFontSize })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("appearance.typography.fontWeight")}
            </div>
            <SettingsNumberInput
              value={settings.editorFontWeight}
              min={100}
              max={900}
              step={100}
              label={t("appearance.typography.fontWeight")}
              onValueChange={(editorFontWeight) =>
                updateSettings({ editorFontWeight })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("appearance.typography.lineHeight")}
            </div>
            <SettingsNumberInput
              value={settings.editorLineHeight}
              min={0.1}
              step={0.1}
              precision={1}
              label={t("appearance.typography.lineHeight")}
              onValueChange={(editorLineHeight) =>
                updateSettings({ editorLineHeight })
              }
            />
          </div>
        </SettingsFieldRow>

        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {t("appearance.typography.interfaceFont")}
          </div>
          <SettingsSwitch
            checked={settings.interfaceFollowEditorFont}
            label={t("appearance.typography.interfaceFont")}
            onCheckedChange={(interfaceFollowEditorFont) =>
              updateSettings({ interfaceFollowEditorFont })
            }
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-md border border-border bg-background/60 p-3">
        <div className="text-xs font-medium text-muted-foreground">
          {t("appearance.spacing.label")}
        </div>

        <SettingsFieldRow count={2}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("appearance.spacing.horizontal")}
            </div>
            <SettingsNumberInput
              value={settings.editorPaddingX}
              min={0}
              step={1}
              suffix="px"
              label={t("appearance.spacing.horizontal")}
              onValueChange={(editorPaddingX) =>
                updateSettings({ editorPaddingX })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {t("appearance.spacing.vertical")}
            </div>
            <SettingsNumberInput
              value={settings.editorPaddingY}
              min={0}
              step={1}
              suffix="px"
              label={t("appearance.spacing.vertical")}
              onValueChange={(editorPaddingY) =>
                updateSettings({ editorPaddingY })
              }
            />
          </div>
        </SettingsFieldRow>
      </div>
    </div>
  );
}
