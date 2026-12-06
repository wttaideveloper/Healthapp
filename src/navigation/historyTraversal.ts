// Whether the screen change now happening came from the browser's own Back / Forward buttons. Pure (no React / React
// Native), so it is unit tested. Native apps never call watchHistoryTraversal, so there it is always false.

let byHistory = false;

/**
 * True from a browser Back / Forward until the person next touches the page. Anything they do in the page afterwards is
 * an action of the app again.
 */
export const arrivedByHistory = (): boolean => byHistory;

type Listening = {
  addEventListener: (type: string, listener: () => void, capture: boolean) => void;
};

/** Must be called before navigation starts listening, so that it hears the browser first. */
export function watchHistoryTraversal(target: Listening): void {
  byHistory = false;
  target.addEventListener(
    "popstate",
    () => {
      byHistory = true;
    },
    true
  );
  for (const type of ["pointerdown", "keydown", "click"]) {
    target.addEventListener(
      type,
      () => {
        byHistory = false;
      },
      true
    );
  }
}
