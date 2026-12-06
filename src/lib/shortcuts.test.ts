import { expect, test } from "vitest";
import {
  eventToShortcut,
  formatShortcutForDisplay,
  shortcutMatchesEvent,
} from "@/lib/shortcuts";

test("uses physical key code when macOS Option transforms letter or digit keys", () => {
  expect(
    shortcutMatchesEvent("Alt+A", {
      key: "å",
      code: "KeyA",
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe(true);

  expect(
    shortcutMatchesEvent("Alt+R", {
      key: "®",
      code: "KeyR",
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe(true);

  expect(
    eventToShortcut({
      key: "Dead",
      code: "KeyE",
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe("Alt+E");

  expect(
    eventToShortcut({
      key: "¡",
      code: "Digit1",
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe("Alt+1");
});

test("keeps matching events without a physical code", () => {
  expect(
    shortcutMatchesEvent("Ctrl+Shift+D", {
      key: "D",
      ctrlKey: true,
      altKey: false,
      shiftKey: true,
      metaKey: false,
    }),
  ).toBe(true);
});

test("maps punctuation codes, ignores unresolved Dead keys, and formats macOS modifiers", () => {
  expect(
    eventToShortcut({
      key: "–",
      code: "Minus",
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe("Alt+-");

  expect(
    eventToShortcut({
      key: "Dead",
      code: "Unidentified",
      ctrlKey: false,
      altKey: true,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBeNull();

  expect(formatShortcutForDisplay("Ctrl+Alt+Shift+Meta+K", true)).toBe("⌃⌥⇧⌘K");
  expect(formatShortcutForDisplay("Escape", true)).toBe("⎋");
  expect(formatShortcutForDisplay("Meta+Alt+Ctrl+K", false)).toBe(
    "Meta+Alt+Ctrl+K",
  );
});

test("supports Space and plus keys in recording, matching, and macOS display", () => {
  expect(
    eventToShortcut({
      key: " ",
      code: "Space",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe("Ctrl+Space");

  expect(
    shortcutMatchesEvent("Ctrl+Space", {
      key: " ",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe(true);

  expect(
    eventToShortcut({
      key: "+",
      code: "NumpadAdd",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe("Ctrl++");

  expect(
    shortcutMatchesEvent("Ctrl++", {
      key: "+",
      code: "NumpadAdd",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    }),
  ).toBe(true);

  expect(formatShortcutForDisplay("Ctrl+Space", true)).toBe("⌃␣");
  expect(formatShortcutForDisplay("Ctrl++", true)).toBe("⌃+");
});
