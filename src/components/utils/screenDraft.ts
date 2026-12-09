import React from "react";
import { arrivedByHistory } from "../../navigation/historyTraversal";
import { isShellSwitchAction } from "../../navigation/shellRoutes";
import {
  ASSESSMENT_SESSION_FIELD,
  assessmentReportId,
  newAssessmentSessionId,
  onReportsRemoved,
} from "./assessmentSession";

/**
 * In-progress, not-yet-submitted values of screens with user input (the Health Age assessment
 * form, the lifestyle questions, the interests step, History / group search, filters and
 * selections, unsaved Report Settings), kept per navigation ROUTE instead of per component instance.
 *
 * Why: resizing the window across the desktop/mobile breakpoint swaps DrawerNavigator's shells,
 * which unmounts every screen and mounts it again (see navigation/shellRoutes.ts). Values held in
 * a screen's own useState were wiped by that, sending the user back to the first question with
 * empty fields. The route key survives the switch, so values stored under it come back.
 *
 * Keying by route (not one global form) keeps each screen's lifetime what it was before:
 * - the same open screen mounted again (a resize) keeps its key and gets its values back;
 * - starting something new opens a new route, so it starts empty as before;
 * - a mobile drawer screen reuses one route, so leaving and returning keeps its values, as before.
 *
 * Nothing is written to device storage or sent to the backend. On the web only, a copy is kept in the
 * tab's session storage so that a refresh does not lose it (navigation/sessionRestore.ts). Drafts are
 * discarded when the user really leaves the screen (useDiscardDraftWhenRouteRemoved), when the
 * user abandons the assessment (discardRouteDraftGroup), when a shell switch drops the screen
 * (pruneRouteDrafts), and all of them when the signed-in account ends or changes
 * (AccountChangeNavigationReset).
 */

type Draft = Record<string, unknown>;

const drafts = new Map<string, Draft>();
/** Route keys per draft group, e.g. the three assessment screens. */
const groups = new Map<string, Set<string>>();
const listeners = new Set<() => void>();

/** The form, questions and interests screens: one assessment, abandoned together. */
export const ASSESSMENT_DRAFT_GROUP = "assessment";

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const notifyListeners = () => {
  listeners.forEach((listener) => listener());
};

const hasField = (draft: Draft | undefined, field: string): draft is Draft =>
  draft !== undefined && Object.prototype.hasOwnProperty.call(draft, field);

const forgetFromGroups = (routeKey: string) => {
  groups.forEach((keys) => keys.delete(routeKey));
};

/**
 * The questions and interests of an assessment belong to the form they were started from, not to the screen instance
 * showing them: going back to the form and forward again opens new screens on a stack, which must find the same answers.
 * Such a draft is named after the form's route and lives exactly as long as the form's own draft.
 */
const CHILD_MARK = "::";
export const childDraftKey = (parentKey: string, name: string): string => `${parentKey}${CHILD_MARK}${name}`;

/** The draft key of an assessment screen: shared with its form when the form is known, otherwise its own route. */
export const assessmentDraftKey = (assessmentKey: unknown, name: string, routeKey: string): string =>
  typeof assessmentKey === "string" && assessmentKey ? childDraftKey(assessmentKey, name) : routeKey;

// An assessment whose saved report was deleted is over as far as that report goes: its id is taken for good, so the
// assessment gets a fresh session id and saving it again (Back to the Interests, Next) makes a new report. See assessmentSession.ts.
onReportsRemoved((ownerId, removedIds) => {
  const removed = new Set(removedIds);
  let changed = false;
  drafts.forEach((draft, key) => {
    const id = assessmentReportId(draft[ASSESSMENT_SESSION_FIELD], ownerId);
    if (id && removed.has(id)) {
      drafts.set(key, { ...draft, [ASSESSMENT_SESSION_FIELD]: newAssessmentSessionId() });
      changed = true;
    }
  });
  if (changed) notifyListeners();
});

const ownerOf = (draftKey: string): string => draftKey.split(CHILD_MARK)[0]!;

/** Removes a route's draft and the drafts belonging to it. True when something was removed. */
const removeDraftsOf = (routeKey: string): boolean => {
  let removed = false;
  Array.from(drafts.keys()).forEach((key) => {
    if (key === routeKey || ownerOf(key) === routeKey) removed = drafts.delete(key) || removed;
  });
  return removed;
};

export type DraftSnapshot = { drafts: [string, Draft][]; groups: [string, string[]][] };

export const snapshotDrafts = (): DraftSnapshot => ({
  drafts: Array.from(drafts.entries()),
  groups: Array.from(groups.entries(), ([group, keys]): [string, string[]] => [group, Array.from(keys)]),
});

/** Puts a saved snapshot back, before any screen has mounted. */
export function restoreDrafts(snapshot: DraftSnapshot): void {
  drafts.clear();
  groups.clear();
  snapshot.drafts.forEach(([key, draft]) => drafts.set(key, draft));
  snapshot.groups.forEach(([group, keys]) => groups.set(group, new Set(keys)));
  notifyListeners();
}

/** Called after every change to any draft. */
export const watchDrafts = (listener: () => void): (() => void) => subscribe(listener);

/** Stores one field of a route's draft. */
export function writeDraft(routeKey: string, field: string, value: unknown): void {
  drafts.set(routeKey, { ...drafts.get(routeKey), [field]: value });
  notifyListeners();
}

/** The value stored under (routeKey, field) right now, or undefined. For event handlers; screens use useRouteDraft. */
export function readDraftField<T>(routeKey: string | undefined, field: string): T | undefined {
  if (!routeKey) return undefined;
  const draft = drafts.get(routeKey);
  return hasField(draft, field) ? (draft[field] as T) : undefined;
}

export type DraftUpdate<T> = T | ((previous: T) => T);

/**
 * useState-shaped state stored under (routeKey, field). Until it is first set it reads as
 * `initialValue` (a value or a factory, as with useState). The setter takes a value or an updater
 * and has a stable identity; updaters receive the latest stored value, so consecutive updates in
 * one handler build on each other as React state updates do. Values are replaced, never mutated.
 */
export function useRouteDraft<T>(
  routeKey: string,
  field: string,
  initialValue: T | (() => T)
): [T, (update: DraftUpdate<T>) => void] {
  // One stable initial value per mounted screen, so snapshots stay referentially stable.
  const [initial] = React.useState<T>(initialValue);

  const read = React.useCallback((): T => {
    const draft = drafts.get(routeKey);
    return hasField(draft, field) ? (draft[field] as T) : initial;
  }, [routeKey, field, initial]);

  const value = React.useSyncExternalStore(subscribe, read, read);

  const setValue = React.useCallback(
    (update: DraftUpdate<T>) => {
      const current = read();
      const next =
        typeof update === "function" ? (update as (previous: T) => T)(current) : update;
      if (Object.is(next, current)) {
        return;
      }
      writeDraft(routeKey, field, next);
    },
    [routeKey, field, read]
  );

  return [value, setValue];
}

/** Forget one route's draft. */
export function discardRouteDraft(routeKey: string): void {
  forgetFromGroups(routeKey);
  if (removeDraftsOf(routeKey)) {
    notifyListeners();
  }
}

/**
 * Forget the drafts of every screen registered in `group` (see useDiscardDraftWhenRouteRemoved).
 * The routes stay registered: on the mobile drawer the same screens (same keys, still mounted)
 * serve the next assessment too, and must be cleared again when that one is abandoned. A route
 * leaves its group only when the route itself is gone (discardRouteDraft, pruneRouteDrafts).
 */
export function discardRouteDraftGroup(group: string): void {
  const keys = groups.get(group);
  if (!keys || keys.size === 0) {
    return;
  }
  let changed = false;
  keys.forEach((routeKey) => {
    changed = removeDraftsOf(routeKey) || changed;
  });
  if (changed) {
    notifyListeners();
  }
}

/**
 * Forget every draft whose route is not in `liveRouteKeys`. Used right after a shell switch, which
 * drops screens without a navigation action (so no beforeRemove fires for them): the new shell's
 * state then lists every route that still exists.
 */
export function pruneRouteDrafts(liveRouteKeys: ReadonlySet<string>): void {
  let changed = false;
  Array.from(drafts.keys()).forEach((routeKey) => {
    if (!liveRouteKeys.has(ownerOf(routeKey))) {
      drafts.delete(routeKey);
      forgetFromGroups(routeKey);
      changed = true;
    }
  });
  if (changed) {
    notifyListeners();
  }
}

/**
 * Forget every draft: the signed-in account ended or changed. Group membership is kept on purpose:
 * screens that stay mounted keep their keys and still belong to their group.
 */
export function discardAllRouteDrafts(): void {
  if (drafts.size === 0) {
    return;
  }
  drafts.clear();
  notifyListeners();
}

type RemovableNavigation = {
  addListener: (
    type: "beforeRemove",
    callback: (event: { data?: { action?: unknown } }) => void
  ) => () => void;
};

/**
 * Discard the screen's draft once the user really leaves it - its route is removed (Back to an
 * earlier screen, browser Back, a navigation reset) - exactly when its useState used to be lost.
 * Three things that are NOT leaving keep the draft: a resize remount (removes nothing), moving
 * the screen into the other shell (a reset marked by markShellSwitch, after which the same route
 * key exists again in the new shell) and the browser's Back / Forward buttons, after which Forward
 * brings the same route back. The draft is dropped on unmount, not in beforeRemove itself,
 * so the screen never blanks while it is still visible on its way out.
 *
 * `group` also registers the route in a draft group, so discardRouteDraftGroup can drop the
 * drafts of related screens together (an abandoned assessment).
 */
export function useDiscardDraftWhenRouteRemoved(
  navigation: RemovableNavigation,
  routeKey: string,
  group?: string
): void {
  React.useEffect(() => {
    if (!group) return;
    let keys = groups.get(group);
    if (!keys) {
      keys = new Set();
      groups.set(group, keys);
    }
    keys.add(routeKey);
  }, [group, routeKey]);

  React.useEffect(() => {
    let leftForGood = false;
    const unsubscribe = navigation.addListener("beforeRemove", (event) => {
      leftForGood = !isShellSwitchAction(event?.data?.action) && !arrivedByHistory();
    });
    return () => {
      unsubscribe();
      if (leftForGood) {
        discardRouteDraft(routeKey);
      }
    };
  }, [navigation, routeKey]);
}
