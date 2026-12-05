import {
  AppWindow,
  History,
  Info,
  Keyboard,
  type LucideIcon,
  MousePointerClick,
  Palette,
  ScrollText,
  SlidersHorizontal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { type SettingsSection, sections } from "@/components/settings/shared";
import { cn } from "@/lib/utils";

const sectionIcons: Record<SettingsSection, LucideIcon> = {
  appearance: Palette,
  window: AppWindow,
  preferences: SlidersHorizontal,
  shortcuts: Keyboard,
  contextMenu: MousePointerClick,
  history: History,
  changelog: ScrollText,
  about: Info,
};

const FOOTER_SECTIONS = new Set<SettingsSection>(["changelog", "about"]);

interface SettingsSidebarProps {
  activeSection: SettingsSection;
  appVersion: string | null;
  macTrafficLightInset?: boolean;
  onSelect: (section: SettingsSection) => void;
}

export function SettingsSidebar({
  activeSection,
  appVersion,
  macTrafficLightInset = false,
  onSelect,
}: SettingsSidebarProps) {
  const { t } = useTranslation("settings");
  const versionText =
    appVersion === null ? "…" : appVersion ? `v${appVersion}` : "—";
  const renderSection = (section: (typeof sections)[number]) => {
    const Icon = sectionIcons[section.id];
    return (
      <button
        key={section.id}
        type="button"
        aria-current={activeSection === section.id ? "page" : undefined}
        onClick={() => onSelect(section.id)}
        className={cn(
          "mb-1 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors",
          activeSection === section.id
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        )}
      >
        <Icon
          className="h-3.5 w-3.5 shrink-0"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <span>{t(section.labelKey)}</span>
      </button>
    );
  };

  return (
    <aside className="flex w-48 shrink-0 flex-col border-r border-border bg-background/60 p-2">
      {macTrafficLightInset ? (
        <div data-tauri-drag-region className="-mx-2 -mt-2 mb-1 h-9 shrink-0" />
      ) : null}
      <div
        data-tauri-drag-region
        className="mb-2 flex items-center gap-2.5 border-b border-border px-2 pb-3 pt-2"
      >
        <img
          src="/favicon.ico"
          alt=""
          className="pointer-events-none h-9 w-9 shrink-0"
        />
        <div className="pointer-events-none min-w-0 select-none">
          <div className="truncate text-sm font-semibold tracking-tight text-foreground">
            Pinote
          </div>
          <div className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
            {versionText}
          </div>
        </div>
      </div>
      {sections
        .filter((section) => !FOOTER_SECTIONS.has(section.id))
        .map(renderSection)}
      <div className="mt-auto pt-2">
        {sections
          .filter((section) => FOOTER_SECTIONS.has(section.id))
          .map(renderSection)}
      </div>
    </aside>
  );
}
