// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WindowSection } from "@/components/settings/WindowSection";
import { DEFAULT_SETTINGS } from "@/stores/settings";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

let container: HTMLDivElement;
let root: Root;

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test("updates new note default settings from WindowSection", async () => {
  const updateSettings = vi.fn().mockResolvedValue(undefined);

  await act(async () => {
    root.render(
      <WindowSection
        settings={{
          ...DEFAULT_SETTINGS,
          newNoteFollowFocused: true,
          newNoteAlwaysOnTop: false,
          newNoteWidth: 360,
          newNoteHeight: 440,
          newNoteOpacity: 0.85,
        }}
        taskbarBusy={false}
        taskbarError={null}
        bringNotesBackBusy={false}
        bringNotesBackError={null}
        bringNotesBackResult={null}
        updateSettings={updateSettings}
        onTaskbarVisibility={vi.fn().mockResolvedValue(undefined)}
        onBringNotesBack={vi.fn().mockResolvedValue(undefined)}
      />,
    );
  });

  const followSwitch = container.querySelector<HTMLButtonElement>(
    'button[role="switch"][aria-label="window.newNote.followFocused"]',
  );
  const topSwitch = container.querySelector<HTMLButtonElement>(
    'button[role="switch"][aria-label="window.newNote.alwaysOnTop"]',
  );
  const widthInput = container.querySelector<HTMLInputElement>(
    'input[aria-label="window.newNote.width"]',
  );
  const heightInput = container.querySelector<HTMLInputElement>(
    'input[aria-label="window.newNote.height"]',
  );
  const opacityInput = container.querySelector<HTMLInputElement>(
    'input[aria-label="window.newNote.opacity"]',
  );

  if (
    !followSwitch ||
    !topSwitch ||
    !widthInput ||
    !heightInput ||
    !opacityInput
  ) {
    throw new Error("Missing new note controls");
  }

  await act(async () => followSwitch.click());
  expect(updateSettings).toHaveBeenCalledWith({ newNoteFollowFocused: false });
  expect(
    container.querySelector(
      'button[aria-label="window.newNote.followFocusedHint"]',
    ),
  ).not.toBeNull();

  await act(async () => topSwitch.click());
  expect(updateSettings).toHaveBeenCalledWith({ newNoteAlwaysOnTop: true });

  const cursorButton = Array.from(
    container.querySelectorAll<HTMLButtonElement>("button"),
  ).find(
    (button) => button.textContent === "window.newNote.positionOptions.cursor",
  );
  if (!cursorButton) throw new Error("Missing cursor position button");
  await act(async () => cursorButton.click());
  expect(updateSettings).toHaveBeenCalledWith({ newNotePosition: "cursor" });

  await act(async () => {
    setInputValue(widthInput, "480");
    widthInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  expect(updateSettings).toHaveBeenCalledWith({ newNoteWidth: 480 });

  await act(async () => {
    setInputValue(heightInput, "320");
    heightInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  expect(updateSettings).toHaveBeenCalledWith({ newNoteHeight: 320 });

  expect(opacityInput.value).toBe("85");
  await act(async () => {
    setInputValue(opacityInput, "60");
    opacityInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  expect(updateSettings).toHaveBeenCalledWith({ newNoteOpacity: 0.6 });
});
