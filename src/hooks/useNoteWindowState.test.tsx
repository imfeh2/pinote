// @vitest-environment happy-dom

import type { getCurrentWindow } from "@tauri-apps/api/window";
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useNoteWindowState } from "@/hooks/useNoteWindowState";
import type { WorkingCopy } from "@/lib/workingCopy";

const mocks = vi.hoisted(() => ({
  saveWindowPreferences: vi.fn(),
}));

vi.mock("@/lib/windowStateCache", () => ({
  saveWindowPreferences: mocks.saveWindowPreferences,
}));

vi.mock("@/lib/logger", () => ({
  logError: vi.fn(),
}));

let container: HTMLDivElement;
let root: Root;
let onMovedHandler: (() => void) | null = null;
let onResizedHandler: (() => void) | null = null;
let latestPersist: (() => Promise<boolean>) | null = null;

function Harness() {
  const opacityRef = useRef(0.9);
  const readOnlyRef = useRef(false);
  const scrollTopRef = useRef(0);
  const appWindow = {
    label: "note-1",
    hide: vi.fn(async () => {}),
    onMoved: vi.fn(async (handler: () => void) => {
      onMovedHandler = handler;
      return () => {
        onMovedHandler = null;
      };
    }),
    onResized: vi.fn(async (handler: () => void) => {
      onResizedHandler = handler;
      return () => {
        onResizedHandler = null;
      };
    }),
    onFocusChanged: vi.fn(async () => () => {}),
  } as unknown as ReturnType<typeof getCurrentWindow>;
  const workingCopy = {
    getSnapshot: () => ({ phase: "ready" }),
    report: vi.fn(),
  } as unknown as WorkingCopy;
  const { persistWindowState } = useNoteWindowState({
    appWindow,
    document: workingCopy,
    initialScrollTop: 0,
    noteOpacityRef: opacityRef,
    noteReadOnlyRef: readOnlyRef,
    noteScrollTopRef: scrollTopRef,
  });
  latestPersist = persistWindowState;
  return null;
}

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  mocks.saveWindowPreferences.mockReset().mockResolvedValue(undefined);
  delete document.documentElement.dataset.customWindowDragging;
  delete document.documentElement.dataset.windowDragging;
  onMovedHandler = null;
  onResizedHandler = null;
  latestPersist = null;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<Harness />);
  });
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  delete document.documentElement.dataset.customWindowDragging;
  delete document.documentElement.dataset.windowDragging;
  container.remove();
  vi.useRealTimers();
});

test("skips onMoved saves during custom dragging and debounces native drag and resize events", async () => {
  document.documentElement.dataset.customWindowDragging = "true";
  onMovedHandler?.();
  onMovedHandler?.();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(mocks.saveWindowPreferences).not.toHaveBeenCalled();

  delete document.documentElement.dataset.customWindowDragging;
  document.documentElement.dataset.windowDragging = "true";
  onMovedHandler?.();
  onMovedHandler?.();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(mocks.saveWindowPreferences).toHaveBeenCalledTimes(1);

  delete document.documentElement.dataset.windowDragging;
  onResizedHandler?.();
  onResizedHandler?.();
  onResizedHandler?.();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(199);
  });
  expect(mocks.saveWindowPreferences).toHaveBeenCalledTimes(1);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(mocks.saveWindowPreferences).toHaveBeenCalledTimes(2);

  onMovedHandler?.();
  await act(async () => {
    await latestPersist?.();
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(mocks.saveWindowPreferences).toHaveBeenCalledTimes(3);
});
