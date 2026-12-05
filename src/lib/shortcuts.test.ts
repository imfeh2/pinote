import { expect, test } from "vitest";
import { eventToShortcut, shortcutMatchesEvent } from "@/lib/shortcuts";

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
