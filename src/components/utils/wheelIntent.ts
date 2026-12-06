/**
 * Tells apart the wheel positions a person chose from the ones a wheel reports on its own.
 *
 * react-native-wheel-picker-expo calls onChange for EVERY scroll position, including those from its own initial placement
 * and from being rebuilt after a box was typed into. Writing them into the form recorded a wheel's starting position as a
 * measurement, replaced typed heights and weights with it, and on a slow device replaced a typed blood pressure with the
 * first item of each list (50/30). Timing cannot separate the two, so a report counts only after a gesture on that wheel.
 *
 * Pure (no React / React Native), so it is unit tested directly.
 */

/** A finger that moved no further than this between touching and lifting tapped; it did not scroll. */
export const TAP_SLOP_PX = 10;

/**
 * How long after a wheel is created a screen reader report is still treated as the wheel placing itself. A person using a
 * screen reader cannot reach and move a wheel that has only just appeared.
 */
export const SCREEN_READER_SETTLE_MS = 1000;

/**
 * What a wheel is showing, judged from the text in the box it fills (never from where the wheel happens to be resting):
 *  - "selected": the box holds a number the wheel has, and the wheel is placed on it. What is shown is what is stored.
 *  - "empty": nothing is entered. The wheel still has to rest somewhere, but that number is only a placeholder: it is not
 *    stored, not validated and not an answer, so it must not look like one.
 *  - "offWheel": the box holds something the wheel cannot show (165.5 cm, 340 lb, a converted 167.64). The wheel is resting
 *    on a stand-in number that is NOT the stored value, so it must not look selected either.
 * The comparison is exact on purpose: it is the same one that decides where the wheel is placed.
 */
export type WheelSelection = "selected" | "empty" | "offWheel";

export function wheelSelection(entry: string, labels: readonly string[]): WheelSelection {
  if (entry.trim() === "") return "empty";
  return labels.includes(entry) ? "selected" : "offWheel";
}

/**
 * The number a tap on the wheel confirms: the one it is resting on, and only while the box is EMPTY. A box that holds
 * something (a typed 165.5 the wheel cannot show) is never replaced by tapping the stand-in the wheel rests on.
 */
export function confirmableItem<Item>(selection: WheelSelection, items: readonly Item[], restingIndex: number): { index: number; item: Item } | null {
  const item = items[restingIndex];
  return selection === "empty" && item !== undefined ? { index: restingIndex, item } : null;
}

export type TouchPoint = { x: number; y: number };

export type WheelReport = {
  /** Position the wheel reports. */
  index: number;
  /** Position the wheel was created at. */
  restingIndex: number;
  /**
   * A screen reader scrolls without any touch. While one is running a report is also accepted when it differs from the
   * position the wheel was created at (and the wheel is no longer new), so the wheels stay usable; the resting position
   * itself is still never recorded.
   */
  screenReader: boolean;
  /** Time since the wheel was created. */
  ageMs: number;
};

export function createWheelIntent() {
  let touched = false;
  let touchedAt: TouchPoint | null = null;

  return {
    /** A touch, click, mouse wheel, trackpad movement or key press on this wheel. */
    gesture(): void {
      touched = true;
    },
    touchStart(point: TouchPoint): void {
      touched = true;
      touchedAt = point;
    },
    /** True when the finger lifted where it landed. */
    touchEnd(point: TouchPoint): boolean {
      const from = touchedAt;
      touchedAt = null;
      return from !== null && Math.hypot(point.x - from.x, point.y - from.y) <= TAP_SLOP_PX;
    },
    accepts({ index, restingIndex, screenReader, ageMs }: WheelReport): boolean {
      return touched || (screenReader && ageMs >= SCREEN_READER_SETTLE_MS && index !== restingIndex);
    },
  };
}
