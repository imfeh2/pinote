// @vitest-environment happy-dom

import { createInstance } from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import settingsZh from "@/i18n/resources/zh-CN/settings";
import { changelog, unreleasedNotes } from "@/lib/changelog";
import { SettingsApp } from "@/SettingsApp";
import { DEFAULT_SETTINGS, type Settings } from "@/stores/settings";

const mocks = vi.hoisted(() => ({
  settings: {} as Settings,
  updateState: {} as Record<string, unknown>,
  runtimePlatform: "windows" as "windows" | "macos" | "other",
  update: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  getContextMenu: vi.fn(),
  getDefaultOpen: vi.fn(),
  contextMenu: vi.fn(),
  defaultOpen: vi.fn(),
  taskbar: vi.fn(),
  dataExport: vi.fn(),
  chooseDirectory: vi.fn(),
  openPath: vi.fn(),
  bringNotesBack: vi.fn(),
  legacyNoteCount: vi.fn(),
  convertLegacyNotes: vi.fn(),
  finishLegacyNotes: vi.fn(),
}));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    settings: mocks.settings,
    updateSettings: mocks.update,
  }),
}));
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({}) }));
vi.mock("@/lib/dataExport", () => ({ exportAppData: mocks.dataExport }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: mocks.chooseDirectory }));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openPath: mocks.openPath,
  openUrl: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.6.3" }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    listen: async () => () => {},
    onResized: async () => () => {},
    isMaximized: async () => false,
    isFullscreen: async () => false,
    minimize: async () => {},
    toggleMaximize: async () => {},
    close: async () => {},
  }),
}));
vi.mock("@/lib/legacyNotes", () => ({
  getLegacyNoteCount: mocks.legacyNoteCount,
  convertLegacyNotes: mocks.convertLegacyNotes,
  finishLegacyNotes: mocks.finishLegacyNotes,
}));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => false,
  enable: mocks.enable,
  disable: mocks.disable,
}));
vi.mock("@/lib/notes", () => ({
  resolveDefaultNotesDirectory: async () => "/notes",
}));
vi.mock("@/lib/windowApi", () => ({
  getDefaultMarkdownOpenEnabled: mocks.getDefaultOpen,
  getOpenWithPinoteEnabled: mocks.getContextMenu,
  getRuntimePlatform: async () => mocks.runtimePlatform,
  setOpenWithPinoteEnabled: mocks.contextMenu,
  setDefaultMarkdownOpenEnabled: mocks.defaultOpen,
  setNoteWindowsSkipTaskbar: mocks.taskbar,
  bringNoteWindowsBackOnScreen: mocks.bringNotesBack,
  setGlobalShortcuts: async () => ({
    newNote: true,
    restoreWindow: true,
    showAllHiddenWindows: true,
    toggleVisibleWindows: true,
  }),
}));
vi.mock("@/lib/updater", () => ({
  getUpdateState: () => mocks.updateState,
  subscribeUpdateState: () => () => {},
  checkForUpdates: async () => ({}),
}));

let container: HTMLDivElement;
let root: Root;
let i18n: ReturnType<typeof createInstance>;
const render = () =>
  root.render(
    <I18nextProvider i18n={i18n}>
      <SettingsApp />
    </I18nextProvider>,
  );

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mocks.settings = { ...DEFAULT_SETTINGS };
  mocks.updateState = { state: "idle", available: false };
  mocks.runtimePlatform = "windows";
  mocks.update.mockReset().mockResolvedValue(undefined);
  mocks.enable.mockReset().mockResolvedValue(undefined);
  mocks.disable.mockReset().mockResolvedValue(undefined);
  mocks.getContextMenu.mockReset().mockResolvedValue(false);
  mocks.getDefaultOpen.mockReset().mockResolvedValue(false);
  mocks.contextMenu.mockReset().mockImplementation(async (enabled) => enabled);
  mocks.defaultOpen.mockReset().mockImplementation(async (enabled) => enabled);
  mocks.taskbar.mockReset().mockResolvedValue(undefined);
  mocks.dataExport.mockReset().mockResolvedValue(null);
  mocks.chooseDirectory.mockReset().mockResolvedValue(null);
  mocks.openPath.mockReset().mockResolvedValue(undefined);
  mocks.bringNotesBack.mockReset().mockResolvedValue(2);
  mocks.legacyNoteCount.mockReset().mockResolvedValue(0);
  mocks.convertLegacyNotes.mockReset().mockResolvedValue(0);
  mocks.finishLegacyNotes.mockReset().mockResolvedValue(undefined);
  i18n = createInstance();
  await i18n.init({
    lng: "zh-CN",
    resources: { "zh-CN": { settings: settingsZh } },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => render());
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function getSwitch(label: string) {
  const element = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[role="switch"]'),
  ).find((button) => button.getAttribute("aria-label") === label);
  if (!element) throw new Error(`Missing switch: ${label}`);
  return element;
}

async function selectPage(label: string) {
  const button = Array.from(
    container.querySelectorAll<HTMLButtonElement>("aside button"),
  ).find((button) => button.textContent === label);
  if (!button) throw new Error(`Missing page: ${label}`);
  await act(async () => button.click());
  expect(button.getAttribute("aria-current")).toBe("page");
}

test("about sections retain heading weights and place actions in the same row", async () => {
  await selectPage("关于");
  const headings = Array.from(container.querySelectorAll("main h2"));
  expect(headings.map((heading) => heading.textContent)).toEqual([
    "应用信息",
    "数据",
    "问题排查",
    "项目",
  ]);
  for (const heading of headings) {
    expect(heading.classList.contains("font-medium")).toBe(true);
    expect(heading.classList.contains("text-muted-foreground")).toBe(true);
  }
  const actions = [["导出数据"], ["保存报告"], ["反馈", "Pinote"]];
  for (const [index, heading] of headings.slice(1).entries()) {
    const row = heading.parentElement;
    expect(row?.classList.contains("justify-between")).toBe(true);
    expect(
      Array.from(
        row?.querySelectorAll("button") ?? [],
        (button) => button.textContent,
      ),
    ).toEqual(actions[index]);
  }
  expect(container.textContent).not.toContain("报告可能包含");
  expect(container.textContent).toContain("https://github.com/imfeh2/pinote");
  expect(container.textContent).toContain("检查更新");
});

test("preferences navigation exposes a persistent confirmation switch and preserves its value on failure", async () => {
  await selectPage("偏好");
  const toggle = () => getSwitch("删除前确认");
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  let finish!: () => void;
  mocks.update.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await act(async () => toggle().click());
  expect(mocks.update).toHaveBeenCalledWith({ confirmNoteDeletion: false });
  expect(toggle().disabled).toBe(true);
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  await act(async () => {
    mocks.settings = { ...mocks.settings, confirmNoteDeletion: false };
    finish();
    render();
  });
  expect(toggle().disabled).toBe(false);
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  mocks.update.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => toggle().click());
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "未能更新设置，请重试。",
  );
  mocks.update.mockImplementationOnce(async () => {
    mocks.settings = { ...mocks.settings, confirmNoteDeletion: true };
  });
  await act(async () => toggle().click());
  await act(async () => render());
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

test("system switches reflect native results without depending on settings file writes", async () => {
  mocks.update.mockRejectedValue(new Error("disk full"));
  await selectPage("偏好");
  for (const label of [
    "开机时打开 Pinote",
    "添加“使用 Pinote 打开”",
    "Markdown 默认应用",
  ]) {
    expect(getSwitch(label).getAttribute("aria-checked")).toBe("false");
    await act(async () => getSwitch(label).click());
    expect(getSwitch(label).getAttribute("aria-checked")).toBe("true");
    await act(async () => getSwitch(label).click());
    expect(getSwitch(label).getAttribute("aria-checked")).toBe("false");
  }
  expect(mocks.enable).toHaveBeenCalledOnce();
  expect(mocks.disable).toHaveBeenCalledOnce();
  expect(mocks.contextMenu.mock.calls).toEqual([[true], [false]]);
  expect(mocks.defaultOpen.mock.calls).toEqual([[true], [false]]);
  expect(mocks.update).not.toHaveBeenCalled();
  mocks.enable.mockRejectedValueOnce(new Error("Access denied"));
  await act(async () => getSwitch("开机时打开 Pinote").click());
  expect(getSwitch("开机时打开 Pinote").getAttribute("aria-checked")).toBe(
    "false",
  );
  expect(container.textContent).toContain(settingsZh.errors.unknown);
});

test("Windows-only integration switches are hidden and not queried on macOS", async () => {
  await act(async () => root.unmount());
  mocks.runtimePlatform = "macos";
  mocks.getContextMenu.mockClear();
  mocks.getDefaultOpen.mockClear();
  root = createRoot(container);
  await act(async () => render());
  await selectPage("偏好");
  expect(container.textContent).not.toContain(
    settingsZh.window.explorerMenu.label,
  );
  expect(container.textContent).not.toContain(
    settingsZh.window.defaultOpener.label,
  );
  expect(mocks.getContextMenu).not.toHaveBeenCalled();
  expect(mocks.getDefaultOpen).not.toHaveBeenCalled();
});

test("navigation and settings follow the grouped order", async () => {
  expect(
    Array.from(
      container.querySelectorAll("aside button"),
      (button) => button.textContent,
    ),
  ).toEqual([
    "外观",
    "偏好",
    "窗口",
    "快捷键",
    "右键菜单",
    "历史记录",
    "更新日志",
    "关于",
  ]);
  const labels = () =>
    Array.from(
      container.querySelectorAll(
        "main div.text-xs.font-medium.text-muted-foreground",
      ),
      (element) => element.textContent,
    );
  await selectPage("偏好");
  expect(labels()).toEqual([
    settingsZh.window.launchAtStartup,
    settingsZh.window.notesDirectory.label,
    settingsZh.preferences.confirmNoteDeletion,
    settingsZh.window.explorerMenu.label,
    settingsZh.window.defaultOpener.label,
  ]);
  await selectPage("窗口");
  expect(labels()).toEqual([
    settingsZh.window.newNote.label,
    settingsZh.window.taskbar.label,
    settingsZh.window.lostNotes.label,
  ]);
  const restore = Array.from(
    container.querySelectorAll<HTMLButtonElement>("main button"),
  ).find((button) => button.textContent === settingsZh.window.lostNotes.action);
  if (!restore) throw new Error("Missing window recovery action");
  await act(async () => restore.click());
  expect(mocks.bringNotesBack).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("已移回 2 个便签。");
});

test("preferences keeps directory selection, busy state, opening and save errors", async () => {
  await selectPage("偏好");
  const choose = container.querySelector<HTMLButtonElement>(
    'button[aria-label="选择文件夹"]',
  );
  const open = container.querySelector<HTMLButtonElement>(
    'button[aria-label="打开文件夹"]',
  );
  const input = container.querySelector<HTMLInputElement>(
    'input[aria-label="便签文件夹"]',
  );
  if (!choose || !open || !input) throw new Error("Missing directory controls");
  expect(input.placeholder).toBe("/notes");
  await act(async () => choose.click());
  expect(mocks.update).not.toHaveBeenCalled();
  let finish!: (path: string) => void;
  mocks.chooseDirectory.mockImplementationOnce(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
  );
  await act(async () => choose.click());
  expect(input.disabled).toBe(true);
  expect(open.disabled).toBe(true);
  expect(choose.disabled).toBe(true);
  mocks.update.mockImplementationOnce(async (patch) => {
    mocks.settings = { ...mocks.settings, ...patch };
  });
  await act(async () => finish("/custom-notes"));
  await act(async () => render());
  expect(mocks.update).toHaveBeenCalledWith({
    newNoteDirectory: "/custom-notes",
  });
  expect(input.value).toBe("/custom-notes");
  expect(input.disabled).toBe(false);
  await act(async () => open.click());
  expect(mocks.openPath).toHaveBeenCalledWith("/custom-notes");
  mocks.chooseDirectory.mockResolvedValueOnce("/another-directory");
  mocks.update.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => choose.click());
  expect(input.value).toBe("/custom-notes");
  expect(container.textContent).toContain(settingsZh.errors.unknown);
});

test("context menu page keeps menu opacity persistence and failure feedback", async () => {
  await selectPage("右键菜单");
  const toggle = getSwitch(settingsZh.contextMenu.opacity);
  const current = mocks.settings.contextMenuFollowNoteOpacity;
  mocks.update.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => toggle.click());
  expect(mocks.update).toHaveBeenCalledWith({
    contextMenuFollowNoteOpacity: !current,
  });
  expect(toggle.getAttribute("aria-checked")).toBe(String(current));
  const dialog = () => document.querySelector('[role="alertdialog"]');
  expect(dialog()?.textContent).toContain(settingsZh.errors.saveSettings);
  const close = Array.from(dialog()?.querySelectorAll("button") ?? []).find(
    (button) => button.textContent === settingsZh.common.close,
  );
  if (!close) throw new Error("Missing close button");
  await act(async () => close.click());
  expect(dialog()).toBeNull();
});

test("taskbar behavior changes only after its preference is saved", async () => {
  await selectPage("窗口");
  mocks.update.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => getSwitch("在任务栏中隐藏便签").click());
  expect(mocks.taskbar).not.toHaveBeenCalled();
  expect(getSwitch("在任务栏中隐藏便签").getAttribute("aria-checked")).toBe(
    "true",
  );
  let finish!: () => void;
  mocks.update.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await act(async () => getSwitch("在任务栏中隐藏便签").click());
  expect(mocks.taskbar).not.toHaveBeenCalled();
  expect(getSwitch("在任务栏中隐藏便签").disabled).toBe(true);
  await act(async () => {
    mocks.settings = { ...mocks.settings, hideNoteWindowsFromTaskbar: false };
    finish();
    render();
  });
  expect(mocks.taskbar).toHaveBeenCalledWith(false);
  expect(getSwitch("在任务栏中隐藏便签").getAttribute("aria-checked")).toBe(
    "false",
  );
});

test("data export handles cancellation, busy state, duplicate clicks, failure and retry", async () => {
  await selectPage("关于");
  const button = () => {
    const result = Array.from(
      container.querySelectorAll<HTMLButtonElement>("main button"),
    ).find(
      (item) =>
        item.textContent === settingsZh.dataExport.export ||
        item.textContent === settingsZh.dataExport.exporting,
    );
    if (!result) throw new Error("Missing export action");
    return result;
  };
  await act(async () => button().click());
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.querySelector('[role="alert"]')).toBeNull();
  let finish!: (value: unknown) => void;
  mocks.dataExport.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await act(async () => {
    button().click();
    button().click();
  });
  expect(mocks.dataExport).toHaveBeenCalledTimes(2);
  expect(button().disabled).toBe(true);
  await act(async () => finish({ fileCount: 3 }));
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    "已导出，共 3 个文件。",
  );
  expect(button().disabled).toBe(false);
  mocks.dataExport.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => button().click());
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    settingsZh.dataExport.failed,
  );
  expect(button().disabled).toBe(false);
  mocks.dataExport.mockResolvedValueOnce({ fileCount: 0 });
  await act(async () => button().click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    "已导出，共 0 个文件。",
  );
});

test("taskbar application failure is explicit and retry reapplies the saved target", async () => {
  await selectPage("窗口");
  mocks.update.mockImplementation(async (patch) => {
    mocks.settings = { ...mocks.settings, ...patch };
  });
  mocks.taskbar.mockRejectedValueOnce(new Error("Access denied"));
  await act(async () => getSwitch("在任务栏中隐藏便签").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    settingsZh.window.taskbar.applyFailed,
  );
  expect(mocks.settings.hideNoteWindowsFromTaskbar).toBe(false);
  const retry = container.querySelector<HTMLButtonElement>(
    '[role="alert"] button',
  );
  if (!retry) throw new Error("Missing retry action");
  await act(async () => retry.click());
  expect(mocks.taskbar.mock.calls).toEqual([[false], [false]]);
  expect(mocks.update).toHaveBeenCalledOnce();
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

test("the changelog page lists unreleased changes and every version, and marks the current one", async () => {
  await selectPage("更新日志");
  const versions = Array.from(
    container.querySelectorAll("main section"),
    (section) => section.getAttribute("aria-label"),
  );
  expect(versions).toEqual([
    ...(unreleasedNotes ? [settingsZh.changelog.unreleased] : []),
    ...changelog.map((entry) => `v${entry.version}`),
  ]);
  const current = container.querySelector('main section[aria-label="v0.6.3"]');
  expect(current?.textContent).toContain(settingsZh.changelog.current);
  const notes = changelog.find((entry) => entry.version === "0.6.3")?.notes;
  await vi.waitFor(() =>
    expect(current?.querySelector(".cm-line")?.textContent).toBe(
      `• ${notes?.["zh-CN"].split("\n")[0].slice(2)}`,
    ),
  );
});

async function openLegacyNotesDialog() {
  await act(async () => root.unmount());
  mocks.legacyNoteCount.mockResolvedValue(3);
  root = createRoot(container);
  await act(async () => render());
  const dialog = () => document.querySelector('[role="alertdialog"]');
  const button = (label: string) => {
    const element = Array.from(
      dialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    ).find((item) => item.textContent === label);
    if (!element) throw new Error(`Missing button: ${label}`);
    return element;
  };
  const labels = () =>
    Array.from(
      dialog()?.querySelectorAll("button") ?? [],
      (item) => item.textContent,
    );
  return { dialog, button, labels };
}

test("notes from the previous editor can be converted only after an export", async () => {
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  const { dialog, button, labels } = await openLegacyNotesDialog();
  expect(dialog()?.textContent).toContain(
    settingsZh.legacyNotes.description.replace("{{count}}", "3"),
  );
  expect(labels()).toEqual([
    settingsZh.legacyNotes.skip,
    settingsZh.legacyNotes.export,
    settingsZh.legacyNotes.convert,
  ]);
  expect(button(settingsZh.legacyNotes.convert).disabled).toBe(true);
  await act(async () => button(settingsZh.legacyNotes.export).click());
  expect(mocks.dataExport).toHaveBeenCalledTimes(1);
  expect(button(settingsZh.legacyNotes.convert).disabled).toBe(true);
  mocks.dataExport.mockResolvedValueOnce({
    destinationPath: "D:\\backup\\pinote.zip",
    fileCount: 4,
  });
  await act(async () => button(settingsZh.legacyNotes.export).click());
  expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe(
    "已导出至 D:\\backup\\pinote.zip",
  );
  expect(button(settingsZh.legacyNotes.convert).disabled).toBe(false);
  mocks.convertLegacyNotes.mockRejectedValueOnce(new Error("disk full"));
  await act(async () => button(settingsZh.legacyNotes.convert).click());
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
    settingsZh.legacyNotes.failed,
  );
  await act(async () => button(settingsZh.legacyNotes.convert).click());
  expect(mocks.convertLegacyNotes).toHaveBeenCalledTimes(2);
  expect(dialog()?.textContent).toContain(settingsZh.legacyNotes.converted);
  expect(dialog()?.querySelector('[role="alert"]')).toBeNull();
  expect(labels()).toEqual([settingsZh.legacyNotes.done]);
  await act(async () => button(settingsZh.legacyNotes.done).click());
  expect(mocks.finishLegacyNotes).not.toHaveBeenCalled();
  expect(dialog()).toBeNull();
});

test("notes that fail to convert can be retried or left as they are", async () => {
  const { dialog, button, labels } = await openLegacyNotesDialog();
  mocks.dataExport.mockResolvedValueOnce({
    destinationPath: "D:\\backup\\pinote.zip",
    fileCount: 4,
  });
  await act(async () => button(settingsZh.legacyNotes.export).click());
  mocks.convertLegacyNotes.mockResolvedValueOnce(2);
  await act(async () => button(settingsZh.legacyNotes.convert).click());
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
    settingsZh.legacyNotes.partial.replace("{{count}}", "2"),
  );
  expect(labels()).toEqual([
    settingsZh.legacyNotes.done,
    settingsZh.legacyNotes.retry,
  ]);
  mocks.convertLegacyNotes.mockResolvedValueOnce(1);
  await act(async () => button(settingsZh.legacyNotes.retry).click());
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
    settingsZh.legacyNotes.partial.replace("{{count}}", "1"),
  );
  await act(async () => button(settingsZh.legacyNotes.done).click());
  expect(mocks.finishLegacyNotes).toHaveBeenCalledTimes(1);
  expect(dialog()).toBeNull();
});

test("skipping the conversion leaves notes unchanged and stops asking", async () => {
  const { dialog, button } = await openLegacyNotesDialog();
  await act(async () => button(settingsZh.legacyNotes.skip).click());
  expect(mocks.dataExport).not.toHaveBeenCalled();
  expect(mocks.convertLegacyNotes).not.toHaveBeenCalled();
  expect(mocks.finishLegacyNotes).toHaveBeenCalledTimes(1);
  expect(dialog()).toBeNull();
});

test("the note conversion waits until the update prompt is handled", async () => {
  mocks.settings = { ...mocks.settings, pendingUpdatePromptVersion: "9.9.9" };
  mocks.updateState = { state: "checking", available: false };
  const { dialog, button } = await openLegacyNotesDialog();
  const updateTitle = settingsZh.updateDialog.title;
  expect(dialog()).toBeNull();
  await act(async () => root.unmount());
  mocks.updateState = {
    state: "available",
    available: true,
    latestVersion: "9.9.9",
  };
  root = createRoot(container);
  await act(async () => render());
  expect(dialog()).toBeNull();
  expect(container.textContent).toContain(updateTitle);
  const later = Array.from(container.querySelectorAll("button")).find(
    (item) => item.textContent === settingsZh.updateDialog.later,
  );
  if (!later) throw new Error("Missing later button");
  await act(async () => later.click());
  expect(container.textContent).not.toContain(updateTitle);
  expect(dialog()?.textContent).toContain(settingsZh.legacyNotes.title);
  await act(async () => button(settingsZh.legacyNotes.skip).click());
  expect(mocks.finishLegacyNotes).toHaveBeenCalledTimes(1);
  expect(dialog()).toBeNull();
});
