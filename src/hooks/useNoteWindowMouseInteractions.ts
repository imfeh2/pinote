import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import type { getCurrentWindow } from "@tauri-apps/api/window";
import {
  type MutableRefObject,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useRef,
} from "react";
import {
  closeNoteContextMenu,
  openNoteContextMenu,
} from "@/lib/contextMenuApi";
import { logError, logInfo } from "@/lib/logger";
import {
  hideWindowDragCursor,
  showWindowDragCursor,
  showWindowDragCursorUntilRelease,
} from "@/lib/windowDragCursor";

import type {
  DragModifier,
  DragMouseButton,
  WheelResizeModifier,
} from "@/stores/settings";

const WINDOW_MIN_WIDTH = 1;
const WINDOW_MIN_HEIGHT = 1;
const WINDOW_MAX_WIDTH = 1920;
const WINDOW_MAX_HEIGHT = 2160;
const WINDOW_RESIZE_WIDTH_STEP = 24;
const WINDOW_RESIZE_HEIGHT_STEP = 30;
const NOTE_OPACITY_MIN = 0;
const NOTE_OPACITY_MAX = 1;
const NOTE_OPACITY_STEP = 0.05;
const WHEEL_STEP_THRESHOLD_PX = 48;
const WHEEL_ACCUMULATOR_RESET_MS = 220;
const OPACITY_PERSIST_DEBOUNCE_MS = 150;
const DRAG_SAMPLE_INTERVAL_MS = 100;

interface DragPosition {
  x: number;
  y: number;
}

interface MiddleDragState {
  button: number;
  allowMove: boolean;
  pointerStartX: number;
  pointerStartY: number;
  pointerCurrentX: number;
  pointerCurrentY: number;
  windowStartX: number;
  windowStartY: number;
  scaleFactor: number;
  moved: boolean;
  ready: boolean;
  startedAt: number;
  lastSampleAt: number;
  inputEvents: number;
  positionRequests: number;
  positionApplied: number;
  coalescedUpdates: number;
  positionErrors: number;
  totalSetPositionMs: number;
  maxSetPositionMs: number;
  lastRequestedPosition: DragPosition | null;
}

interface ModifierState {
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

interface UseNoteWindowMouseInteractionsOptions {
  appWindow: ReturnType<typeof getCurrentWindow>;
  interactionBlocked: boolean;
  noteId: string;
  notePath: string;
  windowLabel: string;
  dragMouseButtons: DragMouseButton[];
  dragModifier: DragModifier;
  wheelOpacityModifier: WheelResizeModifier;
  wheelResizeModifier: WheelResizeModifier;
  noteOpacityRef: MutableRefObject<number>;
  noteReadOnlyRef: MutableRefObject<boolean>;
  noteScrollTopRef: MutableRefObject<number>;
  persistWindowState: (
    visibility?: "visible" | "hidden",
    pushHiddenToTop?: boolean,
    opacity?: number,
    scrollTop?: number,
    readOnly?: boolean,
  ) => Promise<boolean>;
  setNoteOpacityState: (value: number) => void;
  toggleAlwaysOnTop: () => Promise<void> | void;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

interface WheelAccumulator {
  delta: number;
  lastAt: number;
}

function normalizeWheelDeltaY(event: WheelEvent) {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * 120;
  return event.deltaY;
}

function consumeWheelStep(
  accumulator: WheelAccumulator,
  deltaPx: number,
  now: number,
) {
  if (deltaPx === 0) return 0;
  if (
    now - accumulator.lastAt > WHEEL_ACCUMULATOR_RESET_MS ||
    (accumulator.delta !== 0 &&
      Math.sign(accumulator.delta) !== Math.sign(deltaPx))
  ) {
    accumulator.delta = 0;
  }
  accumulator.lastAt = now;
  accumulator.delta += deltaPx;
  if (Math.abs(accumulator.delta) < WHEEL_STEP_THRESHOLD_PX) return 0;
  const direction = accumulator.delta < 0 ? 1 : -1;
  // 传统滚轮单次事件通常超过阈值，直接归零避免单格触发多次；触控板小步幅则保留余量平滑累加
  if (Math.abs(deltaPx) >= WHEEL_STEP_THRESHOLD_PX) {
    accumulator.delta = 0;
  } else {
    accumulator.delta += direction * WHEEL_STEP_THRESHOLD_PX;
  }
  return direction;
}

function modifierMatchesEvent(
  event: ModifierState,
  modifier: WheelResizeModifier,
  physicalCtrlPressed?: boolean,
) {
  if (modifier === "none") return false;
  if (modifier === "alt") {
    return event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey;
  }
  if (modifier === "ctrl") {
    if (physicalCtrlPressed === false) return false;
    return event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
  }
  if (modifier === "shift") {
    return event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
  }
  return event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey;
}

function consumeMouseEvent(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
  if (typeof event.stopImmediatePropagation === "function") {
    event.stopImmediatePropagation();
  }
}

export function useNoteWindowMouseInteractions(
  options: UseNoteWindowMouseInteractionsOptions,
) {
  const {
    appWindow,
    interactionBlocked,
    noteId,
    notePath,
    windowLabel,
    dragMouseButtons,
    dragModifier,
    wheelOpacityModifier,
    wheelResizeModifier,
    noteOpacityRef,
    noteReadOnlyRef,
    noteScrollTopRef,
    persistWindowState,
    setNoteOpacityState,
    toggleAlwaysOnTop,
  } = options;
  const wheelResizeLock = useRef(false);
  const physicalCtrlPressedRef = useRef(false);
  const opacityWheelAccRef = useRef<WheelAccumulator>({ delta: 0, lastAt: 0 });
  const resizeWheelAccRef = useRef<WheelAccumulator>({ delta: 0, lastAt: 0 });
  const opacityPersistTimerRef = useRef<number | null>(null);
  const pendingPersistedOpacityRef = useRef<number | null>(null);
  const middleDragState = useRef<MiddleDragState | null>(null);
  const middleDragPendingPosition = useRef<DragPosition | null>(null);
  const middleDragLastPosition = useRef<DragPosition | null>(null);
  const middleDragPositionInFlight = useRef(false);
  const persistAfterMiddleDrag = useRef(false);
  const suppressNextContextMenu = useRef(false);
  const suppressContextMenuTimer = useRef<number | null>(null);
  const suppressEditorScrollUntilRef = useRef(0);
  const suppressEditorScrollTopRef = useRef(0);

  const setCustomWindowDragging = useCallback((active: boolean) => {
    if (active) {
      document.documentElement.dataset.customWindowDragging = "true";
    } else {
      delete document.documentElement.dataset.customWindowDragging;
    }
  }, []);

  const closeContextMenu = useCallback(() => {
    closeNoteContextMenu(windowLabel).catch((error) => {
      logError("note-window", "close_context_menu_failed", error, {
        windowId: windowLabel,
      });
    });
  }, [windowLabel]);

  const suppressContextMenuOnce = useCallback(() => {
    suppressNextContextMenu.current = true;
    if (suppressContextMenuTimer.current !== null) {
      window.clearTimeout(suppressContextMenuTimer.current);
    }
    suppressContextMenuTimer.current = window.setTimeout(() => {
      suppressContextMenuTimer.current = null;
      suppressNextContextMenu.current = false;
    }, 200);
  }, []);

  useEffect(
    () => () => {
      if (suppressContextMenuTimer.current !== null) {
        window.clearTimeout(suppressContextMenuTimer.current);
        suppressContextMenuTimer.current = null;
      }
      setCustomWindowDragging(false);
    },
    [setCustomWindowDragging],
  );

  useEffect(() => {
    if (!interactionBlocked) return;
    middleDragState.current = null;
    middleDragPendingPosition.current = null;
    persistAfterMiddleDrag.current = false;
    setCustomWindowDragging(false);
    hideWindowDragCursor();
    closeContextMenu();
  }, [closeContextMenu, interactionBlocked, setCustomWindowDragging]);

  const applyMiddleDragPosition = useCallback(async () => {
    if (middleDragPositionInFlight.current) return;
    middleDragPositionInFlight.current = true;
    try {
      while (middleDragPendingPosition.current) {
        const target = middleDragPendingPosition.current;
        middleDragPendingPosition.current = null;
        const last = middleDragLastPosition.current;
        if (last && last.x === target.x && last.y === target.y) continue;
        const state = middleDragState.current;
        const requestStartedAt = performance.now();
        if (state) state.positionRequests += 1;
        try {
          await appWindow.setPosition(new PhysicalPosition(target.x, target.y));
          middleDragLastPosition.current = target;
          if (state) state.positionApplied += 1;
        } catch (error) {
          if (state) state.positionErrors += 1;
          logError("note-window", "move_window_by_drag_failed", error, {
            windowId: windowLabel,
            target: [target.x, target.y],
          });
        } finally {
          if (state) {
            const duration = performance.now() - requestStartedAt;
            state.totalSetPositionMs += duration;
            state.maxSetPositionMs = Math.max(state.maxSetPositionMs, duration);
          }
        }
      }
    } finally {
      middleDragPositionInFlight.current = false;
      if (persistAfterMiddleDrag.current && !middleDragState.current) {
        persistAfterMiddleDrag.current = false;
        void persistWindowState();
      }
    }
  }, [appWindow, persistWindowState, windowLabel]);

  const scheduleMiddleDragPosition = useCallback(() => {
    void applyMiddleDragPosition();
  }, [applyMiddleDragPosition]);

  const queueMiddleDragPosition = useCallback(
    (state: MiddleDragState, target: DragPosition) => {
      const pending = middleDragPendingPosition.current;
      if (pending && pending.x === target.x && pending.y === target.y) return;
      if (pending) state.coalescedUpdates += 1;
      state.lastRequestedPosition = target;
      middleDragPendingPosition.current = target;
      scheduleMiddleDragPosition();
    },
    [scheduleMiddleDragPosition],
  );

  useEffect(() => {
    const handleScrollCapture = (event: Event) => {
      if (Date.now() > suppressEditorScrollUntilRef.current) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains("note-editor")) return;
      const lockedTop = suppressEditorScrollTopRef.current;
      if (Math.abs(target.scrollTop - lockedTop) < 0.5) return;
      target.scrollTop = lockedTop;
    };

    window.addEventListener("scroll", handleScrollCapture, true);
    return () => {
      window.removeEventListener("scroll", handleScrollCapture, true);
    };
  }, []);

  useEffect(() => {
    if (interactionBlocked) return;
    const middleDrag = dragMouseButtons.includes("middle");
    const rightDrag = dragMouseButtons.includes("right");

    const handleMiddleAuxClick = (event: MouseEvent) => {
      if (event.button !== 1) return;
      consumeMouseEvent(event);
    };

    const handlePointerMouseDown = (event: MouseEvent) => {
      if (event.button === 0 && modifierMatchesEvent(event, dragModifier)) {
        consumeMouseEvent(event);
        closeContextMenu();
        suppressContextMenuOnce();
        logInfo("note-window", "window_drag_start", {
          windowId: windowLabel,
          modifier: dragModifier,
        });
        showWindowDragCursorUntilRelease();
        appWindow.startDragging().catch((error) => {
          logError("note-window", "start_dragging_failed", error, {
            windowId: windowLabel,
          });
        });
        return;
      }
      const isMiddleButton = event.button === 1;
      const isDragButton =
        (isMiddleButton && middleDrag) || (event.button === 2 && rightDrag);
      if (!isDragButton && !isMiddleButton) return;
      consumeMouseEvent(event);
      closeContextMenu();
      const startedAt = performance.now();
      const nextState: MiddleDragState = {
        button: event.button,
        allowMove: isDragButton,
        pointerStartX: event.screenX,
        pointerStartY: event.screenY,
        pointerCurrentX: event.screenX,
        pointerCurrentY: event.screenY,
        windowStartX: 0,
        windowStartY: 0,
        scaleFactor: 1,
        moved: false,
        ready: false,
        startedAt,
        lastSampleAt: startedAt,
        inputEvents: 0,
        positionRequests: 0,
        positionApplied: 0,
        coalescedUpdates: 0,
        positionErrors: 0,
        totalSetPositionMs: 0,
        maxSetPositionMs: 0,
        lastRequestedPosition: null,
      };
      middleDragState.current = nextState;
      middleDragPendingPosition.current = null;
      middleDragLastPosition.current = null;
      persistAfterMiddleDrag.current = false;
      logInfo("note-window", "mouse_drag_down", {
        windowId: windowLabel,
        button: event.button,
        dragMouseButtons,
        allowMove: isDragButton,
        screenX: event.screenX,
        screenY: event.screenY,
      });
      Promise.all([appWindow.outerPosition(), appWindow.scaleFactor()])
        .then(([position, scaleFactor]) => {
          const state = middleDragState.current;
          if (!state) return;
          if (state !== nextState) return;
          state.windowStartX = position.x;
          state.windowStartY = position.y;
          state.scaleFactor = scaleFactor;
          state.ready = true;
          if (!state.allowMove) return;
          const deltaX = state.pointerCurrentX - state.pointerStartX;
          const deltaY = state.pointerCurrentY - state.pointerStartY;
          logInfo("note-window", "mouse_drag_ready", {
            windowId: windowLabel,
            outerPosition: [position.x, position.y],
            scaleFactor,
            delta: [deltaX, deltaY],
          });
          if (deltaX === 0 && deltaY === 0) return;
          queueMiddleDragPosition(state, {
            x: state.windowStartX + Math.round(deltaX * state.scaleFactor),
            y: state.windowStartY + Math.round(deltaY * state.scaleFactor),
          });
        })
        .catch((error) => {
          logError("note-window", "prepare_drag_state_failed", error, {
            windowId: windowLabel,
          });
        });
    };

    window.addEventListener("auxclick", handleMiddleAuxClick, true);
    window.addEventListener("mousedown", handlePointerMouseDown, true);
    return () => {
      window.removeEventListener("auxclick", handleMiddleAuxClick, true);
      window.removeEventListener("mousedown", handlePointerMouseDown, true);
    };
  }, [
    appWindow,
    closeContextMenu,
    interactionBlocked,
    dragModifier,
    dragMouseButtons,
    queueMiddleDragPosition,
    suppressContextMenuOnce,
    windowLabel,
  ]);

  useEffect(() => {
    if (interactionBlocked) return;
    const handleMouseMove = (event: MouseEvent) => {
      const state = middleDragState.current;
      if (!state) return;
      consumeMouseEvent(event);
      state.inputEvents += 1;
      state.pointerCurrentX = event.screenX;
      state.pointerCurrentY = event.screenY;
      const deltaX = state.pointerCurrentX - state.pointerStartX;
      const deltaY = state.pointerCurrentY - state.pointerStartY;
      if (deltaX === 0 && deltaY === 0) return;
      if (!state.moved && Math.abs(deltaX) + Math.abs(deltaY) >= 3) {
        state.moved = true;
        if (state.allowMove) {
          setCustomWindowDragging(true);
          showWindowDragCursor();
        }
        logInfo("note-window", "mouse_drag_moved", {
          windowId: windowLabel,
          delta: [deltaX, deltaY],
          ready: state.ready,
          scaleFactor: state.scaleFactor,
        });
      }
      if (!state.ready) return;
      if (!state.allowMove) return;
      queueMiddleDragPosition(state, {
        x: state.windowStartX + Math.round(deltaX * state.scaleFactor),
        y: state.windowStartY + Math.round(deltaY * state.scaleFactor),
      });
      const now = performance.now();
      if (now - state.lastSampleAt >= DRAG_SAMPLE_INTERVAL_MS) {
        state.lastSampleAt = now;
        const lastApplied = middleDragLastPosition.current;
        logInfo("note-window", "mouse_drag_sample", {
          windowId: windowLabel,
          elapsedMs: Math.round(now - state.startedAt),
          pointer: [state.pointerCurrentX, state.pointerCurrentY],
          requested: state.lastRequestedPosition
            ? [state.lastRequestedPosition.x, state.lastRequestedPosition.y]
            : null,
          applied: lastApplied ? [lastApplied.x, lastApplied.y] : null,
          positionInFlight: middleDragPositionInFlight.current,
          inputEvents: state.inputEvents,
          positionRequests: state.positionRequests,
          positionApplied: state.positionApplied,
          coalescedUpdates: state.coalescedUpdates,
        });
      }
    };

    const finishMiddleInteraction = (fromMouseUp: boolean) => {
      const state = middleDragState.current;
      const pendingPosition = middleDragPendingPosition.current;
      const lastAppliedPosition = middleDragLastPosition.current;
      const positionInFlight = middleDragPositionInFlight.current;
      const shouldKeepPendingMove = Boolean(state?.allowMove && state.moved);
      middleDragState.current = null;
      if (!shouldKeepPendingMove) {
        middleDragPendingPosition.current = null;
        middleDragLastPosition.current = null;
      }
      setCustomWindowDragging(false);
      hideWindowDragCursor();
      if (!state) return;
      const completedRequests = state.positionApplied + state.positionErrors;
      logInfo("note-window", "mouse_drag_finished", {
        windowId: windowLabel,
        button: state.button,
        allowMove: state.allowMove,
        moved: state.moved,
        ready: state.ready,
        durationMs: Math.round(performance.now() - state.startedAt),
        pointerStart: [state.pointerStartX, state.pointerStartY],
        pointerEnd: [state.pointerCurrentX, state.pointerCurrentY],
        delta: [
          state.pointerCurrentX - state.pointerStartX,
          state.pointerCurrentY - state.pointerStartY,
        ],
        windowStart: [state.windowStartX, state.windowStartY],
        scaleFactor: state.scaleFactor,
        requested: state.lastRequestedPosition
          ? [state.lastRequestedPosition.x, state.lastRequestedPosition.y]
          : null,
        applied: lastAppliedPosition
          ? [lastAppliedPosition.x, lastAppliedPosition.y]
          : null,
        pending: pendingPosition
          ? [pendingPosition.x, pendingPosition.y]
          : null,
        positionInFlight,
        inputEvents: state.inputEvents,
        positionRequests: state.positionRequests,
        positionApplied: state.positionApplied,
        coalescedUpdates: state.coalescedUpdates,
        positionErrors: state.positionErrors,
        averageSetPositionMs:
          completedRequests > 0
            ? Math.round((state.totalSetPositionMs / completedRequests) * 10) /
              10
            : null,
        maxSetPositionMs: Math.round(state.maxSetPositionMs * 10) / 10,
      });
      if (state.allowMove && state.moved) {
        if (positionInFlight) {
          persistAfterMiddleDrag.current = true;
        } else if (middleDragPendingPosition.current) {
          persistAfterMiddleDrag.current = true;
          scheduleMiddleDragPosition();
        } else {
          void persistWindowState();
        }
      }
      if (state.allowMove && state.button === 2) {
        suppressContextMenuOnce();
        if (fromMouseUp && !state.moved) {
          openNoteContextMenu({
            targetWindowLabel: windowLabel,
            noteId,
            notePath,
            screenX: state.pointerCurrentX,
            screenY: state.pointerCurrentY,
            noteOpacity: noteOpacityRef.current,
            noteReadOnly: noteReadOnlyRef.current,
          }).catch((error) => {
            logError(
              "note-window",
              "open_context_menu_by_right_click_failed",
              error,
              {
                windowId: windowLabel,
              },
            );
          });
        }
      }
      if (fromMouseUp && state.button === 1 && !state.moved) {
        toggleAlwaysOnTop();
      }
    };

    const handleMouseUp = (event: MouseEvent) => {
      const state = middleDragState.current;
      if (!state) return;
      if (event.button !== state.button) return;
      consumeMouseEvent(event);
      finishMiddleInteraction(true);
    };

    const handleBlur = () => {
      finishMiddleInteraction(false);
    };

    window.addEventListener("mousemove", handleMouseMove, true);
    window.addEventListener("mouseup", handleMouseUp, true);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove, true);
      window.removeEventListener("mouseup", handleMouseUp, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, [
    interactionBlocked,
    noteId,
    notePath,
    noteOpacityRef,
    noteReadOnlyRef,
    persistWindowState,
    queueMiddleDragPosition,
    scheduleMiddleDragPosition,
    setCustomWindowDragging,
    suppressContextMenuOnce,
    toggleAlwaysOnTop,
    windowLabel,
  ]);

  const resizeWindowByWheel = useCallback(
    async (direction: number, anchorX: number, anchorY: number) => {
      if (direction === 0 || wheelResizeLock.current) return;

      wheelResizeLock.current = true;
      try {
        const [size, position, rawScaleFactor] = await Promise.all([
          appWindow.innerSize(),
          appWindow.outerPosition(),
          appWindow.scaleFactor(),
        ]);
        const scaleFactor =
          Number.isFinite(rawScaleFactor) && rawScaleFactor > 0
            ? rawScaleFactor
            : 1;
        const widthStep = Math.max(
          1,
          Math.round(WINDOW_RESIZE_WIDTH_STEP * scaleFactor),
        );
        const heightStep = Math.max(
          1,
          Math.round(WINDOW_RESIZE_HEIGHT_STEP * scaleFactor),
        );
        const minWidth = Math.max(
          1,
          Math.round(WINDOW_MIN_WIDTH * scaleFactor),
        );
        const minHeight = Math.max(
          1,
          Math.round(WINDOW_MIN_HEIGHT * scaleFactor),
        );
        const maxWidth = Math.round(WINDOW_MAX_WIDTH * scaleFactor);
        const maxHeight = Math.round(WINDOW_MAX_HEIGHT * scaleFactor);
        const width = clamp(
          size.width + widthStep * direction,
          minWidth,
          maxWidth,
        );
        const height = clamp(
          size.height + heightStep * direction,
          minHeight,
          maxHeight,
        );
        if (width === size.width && height === size.height) return;
        const viewportWidth = Math.max(window.innerWidth, 1);
        const viewportHeight = Math.max(window.innerHeight, 1);
        const anchorRatioX = clamp(anchorX / viewportWidth, 0, 1);
        const anchorRatioY = clamp(anchorY / viewportHeight, 0, 1);
        const nextX = Math.round(
          position.x + (size.width - width) * anchorRatioX,
        );
        const nextY = Math.round(
          position.y + (size.height - height) * anchorRatioY,
        );
        await appWindow.setSize(new PhysicalSize(width, height));
        await appWindow.setPosition(new PhysicalPosition(nextX, nextY));
        logInfo("note-window", "window_resized_by_wheel", {
          windowId: windowLabel,
          size: [width, height],
          position: [nextX, nextY],
        });
      } catch (error) {
        logError("note-window", "resize_window_by_wheel_failed", error, {
          windowId: windowLabel,
        });
      } finally {
        window.setTimeout(() => {
          wheelResizeLock.current = false;
        }, 16);
      }
    },
    [appWindow, windowLabel],
  );

  const scheduleOpacityPersist = useCallback(
    (nextOpacity: number) => {
      pendingPersistedOpacityRef.current = nextOpacity;
      if (opacityPersistTimerRef.current !== null) {
        window.clearTimeout(opacityPersistTimerRef.current);
      }
      opacityPersistTimerRef.current = window.setTimeout(() => {
        opacityPersistTimerRef.current = null;
        const pending = pendingPersistedOpacityRef.current;
        pendingPersistedOpacityRef.current = null;
        if (pending === null) return;
        void persistWindowState(undefined, false, pending);
      }, OPACITY_PERSIST_DEBOUNCE_MS);
    },
    [persistWindowState],
  );

  useEffect(() => {
    return () => {
      if (opacityPersistTimerRef.current !== null) {
        window.clearTimeout(opacityPersistTimerRef.current);
        opacityPersistTimerRef.current = null;
      }
      const pending = pendingPersistedOpacityRef.current;
      pendingPersistedOpacityRef.current = null;
      if (pending !== null) {
        void persistWindowState(undefined, false, pending);
      }
    };
  }, [persistWindowState]);

  const adjustOpacityByWheel = useCallback(
    (direction: number) => {
      if (direction === 0) return;
      const nextOpacity = clamp(
        Math.round(
          (noteOpacityRef.current + NOTE_OPACITY_STEP * direction) * 100,
        ) / 100,
        NOTE_OPACITY_MIN,
        NOTE_OPACITY_MAX,
      );
      if (nextOpacity === noteOpacityRef.current) return;
      noteOpacityRef.current = nextOpacity;
      setNoteOpacityState(nextOpacity);
      logInfo("note-window", "opacity_adjusted", {
        windowId: windowLabel,
        next: nextOpacity,
      });
      scheduleOpacityPersist(nextOpacity);
    },
    [noteOpacityRef, scheduleOpacityPersist, setNoteOpacityState, windowLabel],
  );

  useEffect(() => {
    const isControlKey = (event: KeyboardEvent) =>
      event.key === "Control" ||
      event.code === "ControlLeft" ||
      event.code === "ControlRight";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isControlKey(event)) physicalCtrlPressedRef.current = true;
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (isControlKey(event)) physicalCtrlPressedRef.current = false;
    };
    const handleBlur = () => {
      physicalCtrlPressedRef.current = false;
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  useEffect(() => {
    if (interactionBlocked) return;
    const handleWindowWheel = (event: WheelEvent) => {
      const consumeWheelEvent = () => {
        const editor =
          event.target instanceof HTMLElement
            ? event.target.closest<HTMLElement>(".note-editor")
            : document.querySelector<HTMLElement>(".note-editor");
        suppressEditorScrollTopRef.current =
          editor?.scrollTop ?? noteScrollTopRef.current;
        suppressEditorScrollUntilRef.current = Date.now() + 140;
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") {
          event.stopImmediatePropagation();
        }
      };

      const now = performance.now();
      const deltaPx = normalizeWheelDeltaY(event);
      if (
        modifierMatchesEvent(
          event,
          wheelOpacityModifier,
          physicalCtrlPressedRef.current,
        )
      ) {
        consumeWheelEvent();
        closeContextMenu();
        const direction = consumeWheelStep(
          opacityWheelAccRef.current,
          deltaPx,
          now,
        );
        if (direction !== 0) adjustOpacityByWheel(direction);
        return;
      }
      if (
        !modifierMatchesEvent(
          event,
          wheelResizeModifier,
          physicalCtrlPressedRef.current,
        )
      ) {
        return;
      }
      consumeWheelEvent();
      closeContextMenu();
      const direction = consumeWheelStep(
        resizeWheelAccRef.current,
        deltaPx,
        now,
      );
      if (direction !== 0) {
        void resizeWindowByWheel(direction, event.clientX, event.clientY);
      }
    };

    window.addEventListener("wheel", handleWindowWheel, {
      capture: true,
      passive: false,
    });
    return () => {
      window.removeEventListener("wheel", handleWindowWheel, {
        capture: true,
      });
    };
  }, [
    adjustOpacityByWheel,
    closeContextMenu,
    interactionBlocked,
    noteScrollTopRef,
    resizeWindowByWheel,
    wheelOpacityModifier,
    wheelResizeModifier,
  ]);

  useEffect(() => {
    if (
      interactionBlocked ||
      (wheelResizeModifier !== "alt" &&
        wheelOpacityModifier !== "alt" &&
        dragModifier !== "alt")
    ) {
      return;
    }

    const suppressBareAlt = (event: KeyboardEvent) => {
      if (event.key !== "Alt") return;
      if (event.ctrlKey || event.shiftKey || event.metaKey) return;
      event.preventDefault();
    };

    window.addEventListener("keydown", suppressBareAlt, true);
    window.addEventListener("keyup", suppressBareAlt, true);
    return () => {
      window.removeEventListener("keydown", suppressBareAlt, true);
      window.removeEventListener("keyup", suppressBareAlt, true);
    };
  }, [
    dragModifier,
    interactionBlocked,
    wheelOpacityModifier,
    wheelResizeModifier,
  ]);

  const openContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (interactionBlocked) {
        event.preventDefault();
        return;
      }
      if (
        middleDragState.current?.button === 2 ||
        suppressNextContextMenu.current
      ) {
        suppressNextContextMenu.current = false;
        event.preventDefault();
        return;
      }
      event.preventDefault();
      const screenX = event.screenX;
      const screenY = event.screenY;
      openNoteContextMenu({
        targetWindowLabel: windowLabel,
        noteId,
        notePath,
        screenX,
        screenY,
        noteOpacity: noteOpacityRef.current,
        noteReadOnly: noteReadOnlyRef.current,
      }).catch((error) => {
        logError("note-window", "open_context_menu_window_failed", error, {
          windowId: windowLabel,
          noteId,
        });
      });
    },
    [
      interactionBlocked,
      noteId,
      noteOpacityRef,
      notePath,
      noteReadOnlyRef,
      windowLabel,
    ],
  );

  return {
    openContextMenu,
  };
}
