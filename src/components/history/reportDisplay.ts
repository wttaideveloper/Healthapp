import { glucoseReadingsForReport } from "../utils/glucoseStatus";

/**
 * What a stored report row looks like on a History card. Pure and defensive: a report whose stored
 * JSON is damaged or missing a field still produces a card (the missing value is simply left out);
 * nothing is invented.
 */

/** Parses a stored JSON string; `fallback` for anything that is not valid JSON. */
export const safeJsonParse = <T,>(value: unknown, fallback: T): T => {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "undefined" || trimmed === "null") return fallback;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return fallback;
  }
};

export type GlucoseChip = {
  measurement: "fasting" | "postMeal" | "unspecified";
  value: string;
  unit: string;
};

export type ReportDisplay = {
  /** "" when the report holds no name at all (the card then shows a localized "Unknown"). */
  name: string;
  /** The stored key ("male", "female"); the card translates it. "" when not recorded. */
  gender: string;
  age: string;
  height: string;
  weight: string;
  /** "" when the report holds no Health Age. */
  healthAge: string;
  /** "120/80", or null when the report holds no usable pair. */
  bloodPressure: string | null;
  glucose: GlucoseChip[];
};

const text = (value: unknown): string => {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
};

/** The first of `keys` that holds a non-empty value. */
const pick = (source: Record<string, unknown> | null | undefined, ...keys: string[]): string => {
  if (!source) return "";
  for (const key of keys) {
    const found = text(source[key]);
    if (found) return found;
  }
  return "";
};

const PAIR = /^\d+(\.\d+)?\s*\/\s*\d+(\.\d+)?$/;

const bloodPressureOf = (details: Record<string, unknown>): string | null => {
  const sys = text(details.bloodPressureSys);
  const dia = text(details.bloodPressureDia);
  if (sys && dia) return `${sys}/${dia}`;
  const combined = text(details.bloodPressure);
  return PAIR.test(combined) ? combined.replace(/\s+/g, "") : null;
};

const glucoseOf = (details: Record<string, unknown>): GlucoseChip[] => {
  try {
    // `details` is stored JSON (older reports lack fields); glucoseReadingsForReport checks the type of every field it reads.
    return glucoseReadingsForReport(details as Parameters<typeof glucoseReadingsForReport>[0]).map((reading) => ({
      measurement: reading.measurement,
      value: reading.value,
      unit: reading.unit,
    }));
  } catch {
    return [];
  }
};

/** `row` is the stored report row; `details` its parsed report_data. */
export const describeReport = (
  row: unknown,
  details: Record<string, unknown> | null | undefined
): ReportDisplay => {
  const safeDetails = details && typeof details === "object" && !Array.isArray(details) ? details : {};
  const rowFields = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  return {
    name: pick(safeDetails, "name", "Name") || pick(rowFields, "user_name", "userName"),
    gender: pick(safeDetails, "gender", "Gender"),
    age: pick(safeDetails, "age", "Age"),
    height: pick(safeDetails, "height", "Height"),
    weight: pick(safeDetails, "weight", "Weight"),
    healthAge: pick(safeDetails, "healthAge", "HealthAge", "health_age"),
    bloodPressure: bloodPressureOf(safeDetails),
    glucose: glucoseOf(safeDetails),
  };
};

/** Local `YYYY-MM-DD` for a Date (the form the filters send to storage). */
export const localDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export type FilterChipSpec = { key: string; label: string; onRemove: () => void };

/** One removable chip per filter that is set, so the chosen values are visible outside the dialog. */
export const buildFilterChips = (
  t: (key: string) => string,
  filters: { name: string; gender: string; fromDate: Date | null; toDate: Date | null },
  clear: { name: () => void; gender: () => void; fromDate: () => void; toDate: () => void }
): FilterChipSpec[] => {
  const chips: FilterChipSpec[] = [];
  if (filters.name.trim()) {
    chips.push({ key: "name", label: `${t("Is_Name")}: ${filters.name.trim()}`, onRemove: clear.name });
  }
  if (filters.fromDate) {
    chips.push({
      key: "from",
      label: `${t("Fs_From")}: ${filters.fromDate.toLocaleDateString()}`,
      onRemove: clear.fromDate,
    });
  }
  if (filters.toDate) {
    chips.push({
      key: "to",
      label: `${t("Fs_To")}: ${filters.toDate.toLocaleDateString()}`,
      onRemove: clear.toDate,
    });
  }
  if (filters.gender) {
    chips.push({ key: "gender", label: `${t("gender")}: ${t(filters.gender)}`, onRemove: clear.gender });
  }
  return chips;
};

/** How many of the History filters are set. */
export const countActiveFilters = (filters: {
  name: string;
  gender: string;
  fromDate: Date | null;
  toDate: Date | null;
}): number =>
  (filters.name.trim() ? 1 : 0) +
  (filters.gender ? 1 : 0) +
  (filters.fromDate ? 1 : 0) +
  (filters.toDate ? 1 : 0);
