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
