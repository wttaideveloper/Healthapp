import React from "react";

/**
 * In-progress answers of the Health Age assessment form (screens/healthAgeTest.tsx), kept outside
 * the screen component so they survive the screen being mounted again.
 *
 * Why this exists: DrawerNavigator renders two different navigators - the desktop shell
 * (WebNavigator) from 900px wide and the mobile shell (Stack + Drawer) below 860px, see
 * shellBreakpoints.ts. Resizing the window across that breakpoint swaps one navigator for the
 * other, and React unmounts the old one together with every screen in it. React Navigation hands
 * the open form's route (same key, same params) to the new navigator, but the form component itself
 * is created again from scratch. While these values were the screen's own useState, every such
 * resize sent the user back to "What is your name?" with every field empty.
 *
 * Drafts are kept per form ROUTE (its navigation key), not as one global form, so the form's
 * lifetime is exactly what it was before - only remounts no longer wipe it:
 * - the same open form mounted again (the resize case) keeps its route key and gets its answers back;
 * - starting a new assessment on the desktop shell opens a new route, so it starts blank as before;
 * - the mobile drawer reuses one form route, so leaving and returning keeps the answers there, as before.
 *
 * Memory only: nothing is written to device storage and nothing is sent to the backend. A route's
 * draft is discarded when that route is removed from navigation (healthAgeTest's beforeRemove
 * listener), and every draft is discarded when the signed-in account ends or changes
 * (AccountChangeNavigationReset).
 */

export type AssessmentFormValues = {
  name: string;
  age: string;
  gender: string;
  height_Ft: string;
  height_In: string;
  height_Cm: string;
  weight_Kg: string;
  weight_Lb: string;
  weight_Lb_points: string;
  weight_Kg_points: string;
  waist_Circumference_In: string;
  waist_Circumference_In_points: string;
  waist_Circumference_Cm: string;
  waist_Circumference_Cm_points: string;
  blood_pressure_sys: string;
  blood_pressure_dia: string;
  blood_glucose_mg: string;
  blood_glucose_mmol: string;
  blood_glucose_mmol_points: string;
};

export type AssessmentDraft = {
  /** Current question, 1-8. */
  step: number;
  /** Whether the "Let's get started" hint is still shown. */
  popup: boolean;
  value: AssessmentFormValues;
  selectedAge: string;
  selectedHeightUnit: string;
  selectedWeightUnit: string;
  selectedWaistUnit: string;
  selectedGlucoseUnit: string;
  switchValue: string;
};

/**
 * The form's starting state. These are exactly the initial values healthAgeTest.tsx used when the
 * fields were its own useState - keep them identical so a new form looks as it always did.
 */
const createInitialDraft = (): AssessmentDraft => ({
  step: 1,
  popup: true,
  value: {
    name: "",
    age: "",
    gender: "",
    height_Ft: "",
    height_In: "",
    height_Cm: "",
    weight_Kg: "",
    weight_Lb: "",
    weight_Lb_points: "",
    weight_Kg_points: "",
    waist_Circumference_In: "32",
    waist_Circumference_In_points: "",
    waist_Circumference_Cm: "",
    waist_Circumference_Cm_points: "",
    blood_pressure_sys: "",
    blood_pressure_dia: "",
    blood_glucose_mg: "",
    blood_glucose_mmol: "",
    blood_glucose_mmol_points: "",
  },
  selectedAge: "",
  selectedHeightUnit: "ft in",
  selectedWeightUnit: "Lb",
  selectedWaistUnit: "In",
  selectedGlucoseUnit: "mg/dL",
  switchValue: "fasting",
});

/**
 * What a form route without a draft reads. Never mutated - every update replaces objects instead
 * of changing them - so handing out the same references keeps snapshots stable for
 * useSyncExternalStore.
 */
const NEW_FORM: AssessmentDraft = createInitialDraft();

const drafts = new Map<string, AssessmentDraft>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const notify = () => {
  listeners.forEach((listener) => listener());
};

const readDraft = (routeKey: string): AssessmentDraft => drafts.get(routeKey) ?? NEW_FORM;

export type DraftUpdate<T> = T | ((previous: T) => T);

/**
 * useState-shaped access to one field of the draft that belongs to the form route `routeKey`.
 * The setter takes a value or an updater function, like a React state setter, and its identity
 * is stable. Updater functions receive the latest stored value, so consecutive updates in one
 * handler build on each other the same way React state updates do.
 */
export function useAssessmentDraftField<K extends keyof AssessmentDraft>(
  routeKey: string,
  field: K
): [AssessmentDraft[K], (update: DraftUpdate<AssessmentDraft[K]>) => void] {
  const getSnapshot = React.useCallback(
    () => readDraft(routeKey)[field],
    [routeKey, field]
  );
  const fieldValue = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setField = React.useCallback(
    (update: DraftUpdate<AssessmentDraft[K]>) => {
      const current = readDraft(routeKey);
      const next =
        typeof update === "function"
          ? (update as (previous: AssessmentDraft[K]) => AssessmentDraft[K])(current[field])
          : update;

      if (Object.is(next, current[field])) {
        return;
      }

      drafts.set(routeKey, { ...current, [field]: next });
      notify();
    },
    [routeKey, field]
  );

  return [fieldValue, setField];
}

/** Forget the draft of one form route: the user left that form for good. */
export function discardAssessmentDraft(routeKey: string): void {
  if (drafts.delete(routeKey)) {
    notify();
  }
}

/** Forget every draft: the signed-in account ended or changed. */
export function discardAllAssessmentDrafts(): void {
  if (drafts.size === 0) {
    return;
  }
  drafts.clear();
  notify();
}
