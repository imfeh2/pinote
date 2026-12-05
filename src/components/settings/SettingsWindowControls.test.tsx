// @vitest-environment happy-dom

import { createInstance } from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SettingsWindowControls } from "@/components/settings/SettingsWindowControls";
import settingsEn from "@/i18n/resources/en-US/settings";
import type { RuntimePlatform } from "@/lib/windowApi";

const mocks = vi.hoisted(() => ({
  showWindowsSnapOverlay: vi.fn(),
}));

vi.mock("@/lib/windowApi", () => ({
  showWindowsSnapOverlay: mocks.showWindowsSnapOverlay,
}));

let container: HTMLDivElement;
let root: Root;
let i18n: ReturnType<typeof createInstance>;

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  mocks.showWindowsSnapOverlay.mockReset().mockResolvedValue(undefined);
  i18n = createInstance();
  await i18n.init({
    lng: "en-US",
    resources: { "en-US": { settings: settingsEn } },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
});

async function renderControls(
  platform: RuntimePlatform,
  maximized = false,
  handlers = {
    onMinimize: vi.fn(),
    onToggleMaximize: vi.fn(),
    onClose: vi.fn(),
  },
) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <SettingsWindowControls
          platform={platform}
          maximized={maximized}
          {...handlers}
        />
      </I18nextProvider>,
    ),
  );
  return handlers;
}

test("macOS hides custom window controls in favor of native traffic lights", async () => {
  await renderControls("macos");
  expect(container.querySelectorAll("button")).toHaveLength(0);
});

test("Windows controls invoke actions and trigger snap overlay on maximize hover", async () => {
  const handlers = await renderControls("windows", false);
  const minimize = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Minimize"]',
  );
  const maximize = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Maximize"]',
  );
  const close = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Close"]',
  );
  if (!minimize || !maximize || !close) throw new Error("Missing buttons");

  await act(async () => {
    minimize.click();
    close.click();
  });
  expect(handlers.onMinimize).toHaveBeenCalledOnce();
  expect(handlers.onClose).toHaveBeenCalledOnce();

  await act(async () => {
    maximize.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
  });
  expect(mocks.showWindowsSnapOverlay).toHaveBeenCalledOnce();

  await act(async () => {
    maximize.click();
  });
  expect(handlers.onToggleMaximize).toHaveBeenCalledOnce();
});

test("Linux controls switch maximize label when maximized and do not call Windows snap overlay", async () => {
  await renderControls("other", true);
  const restore = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Restore"]',
  );
  if (!restore) throw new Error("Missing restore button");
  await act(async () => {
    restore.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(600);
  });
  expect(mocks.showWindowsSnapOverlay).not.toHaveBeenCalled();
});
