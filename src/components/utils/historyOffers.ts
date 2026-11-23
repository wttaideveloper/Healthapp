// History protection status, and the one kind of offer the app can make about history it cannot yet
// tie to the signed-in account.
//
//   UNASSIGNED reports   saved before accounts were tracked (placeholder owner "user"/"web", or none).
//                        Nothing says whose they are, so they are visible to NOBODY (accounts and
//                        guests alike), are never merged into an account, and are never offered to
//                        one: there is no reliable ownership evidence, and none is invented (see
//                        historyStorage.ts). This module only reports HOW MANY there are.
//
//   "recovered" offers   history an earlier DESKTOP version saved under an old random-port origin,
//                        found and staged by the desktop app (electron/historyRecovery.cjs). It is
//                        offered ONLY to the account that was signed in inside that same old storage
//                        (the only evidence available) and only after the desktop app's own native
//                        confirmation dialog. Accepting imports COPIES. Recovered data with no such
//                        evidence is quarantined: offered to nobody, not even a guest.
//
// Nothing here is automatic, and nothing reveals report contents: only counts and progress.

import { getCurrentOwnerId, GUEST_OWNER_ID } from "./historyStorage";
import { countUnassignedLegacyReports, importRecoveredHistory } from "./reportService";

export type HistoryOffer = { kind: "recovered"; sourceId: string; count: number };

export type RecoveryScanState =
  | "running"
  | "scheduled"
  | "never-run"
  | "incomplete"
  | "finished"
  | "no-previous-data";

/** Counts and progress only. Never a record, an e-mail address or a file path. */
export type DesktopRecoveryStatus = {
  scanState: RecoveryScanState;
  /** Old storage locations the heuristic scan proposed, and how many are still unread. */
  candidates: number;
  unresolved: number;
  interrupted: boolean;
  /** Scan files skipped (too large) or unreadable: discovery may have missed locations. */
  filesSkipped: number;
  filesFailed: number;
  /** Whether this launch's storage backup is verified complete. */
  backupOk: boolean;
  /** Recovered reports found for THIS account, awaiting its confirmation. */
  reportsForThisAccount: number;
  /** Recovered reports that cannot be tied to this account: quarantined, kept, not shown. */
  reportsNotLinked: number;
  /** Recovered sources that could not be parsed: kept untouched, not importable. */
  unreadableSources: number;
};

export type HistoryProtectionStatus = {
  /** Unassigned reports kept untouched on this device; null when they could not be counted. */
  unassignedReports: number | null;
  /** Desktop (Electron) recovery progress; null outside the desktop app or when unavailable. */
  desktop: DesktopRecoveryStatus | null;
};

type RecoveryBridge = {
  summary?: (ownerId: string) => Promise<{
    ok: boolean;
    sources?: Array<{ sourceId?: unknown; reports?: unknown }>;
  }>;
  status?: (ownerId: string) => Promise<{
    ok: boolean;
    enabled?: boolean;
    scan?: {
      state?: unknown;
      candidates?: unknown;
      unresolved?: unknown;
      interrupted?: unknown;
    };
    discovery?: { filesSkipped?: unknown; filesFailed?: unknown };
    backup?: { status?: unknown };
    sources?: {
      forYou?: { reports?: unknown };
      notLinked?: { reports?: unknown };
      unreadable?: unknown;
    };
  }>;
  scan?: () => Promise<{ ok: boolean; started?: boolean }>;
  fetch?: (
    ownerId: string,
    sourceId: string
  ) => Promise<{
    ok: boolean;
    code?: string;
    reportsRaw?: unknown;
    groupsRaw?: unknown;
    reportGroupsRaw?: unknown;
  }>;
  markImported?: (ownerId: string, sourceId: string, count: number) => Promise<{ ok: boolean }>;
};

// Read through a local cast so this file does not depend on the desktop type declarations.
const getRecoveryBridge = (): RecoveryBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { historyRecovery?: RecoveryBridge } })
        .healthAgeDesktop?.historyRecovery;

const asCount = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;

const SCAN_STATES: readonly RecoveryScanState[] = [
  "running",
  "scheduled",
  "never-run",
  "incomplete",
  "finished",
  "no-previous-data",
];

/**
 * Offers available to the CURRENT session. Never throws; an unreadable source simply offers
 * nothing. A guest is never offered anything: recovered history belongs to an account.
 */
export const getHistoryOffers = async (): Promise<HistoryOffer[]> => {
  const offers: HistoryOffer[] = [];

  let ownerId: string;
  try {
    ownerId = await getCurrentOwnerId();
  } catch {
    return offers;
  }
  if (ownerId === GUEST_OWNER_ID) return offers;

  try {
    const bridge = getRecoveryBridge();
    if (bridge?.summary) {
      const result = await bridge.summary(ownerId);
      if (result?.ok && Array.isArray(result.sources)) {
        for (const source of result.sources) {
          if (
            typeof source?.sourceId === "string" &&
            typeof source.reports === "number" &&
            Number.isInteger(source.reports) &&
            source.reports > 0
          ) {
            offers.push({ kind: "recovered", sourceId: source.sourceId, count: source.reports });
          }
        }
      }
    }
  } catch (error) {
    console.warn("Could not check for recovered history:", error);
  }

  return offers;
};

/**
 * What is being protected and how far recovery got, for the History screen. Never throws and never
 * contains report contents. "Nothing found" is never presented as proof that nothing exists: the
 * desktop discovery step is a heuristic, and `scanState` / the file counts say when it is incomplete.
 */
export const getHistoryProtectionStatus = async (): Promise<HistoryProtectionStatus> => {
  let unassignedReports: number | null = null;
  try {
    unassignedReports = await countUnassignedLegacyReports();
  } catch (error) {
    console.warn("Could not count the unassigned reports:", error);
  }

  let desktop: DesktopRecoveryStatus | null = null;
  try {
    const bridge = getRecoveryBridge();
    if (bridge?.status) {
      let ownerId = "";
      try {
        ownerId = await getCurrentOwnerId();
      } catch {
        ownerId = "";
      }
      const result = await bridge.status(ownerId === GUEST_OWNER_ID ? "" : ownerId);
      if (result?.ok && result.enabled !== false && result.scan) {
        const state = SCAN_STATES.find((candidate) => candidate === result.scan?.state);
        if (state) {
          desktop = {
            scanState: state,
            candidates: asCount(result.scan.candidates),
            unresolved: asCount(result.scan.unresolved),
            interrupted: result.scan.interrupted === true,
            filesSkipped: asCount(result.discovery?.filesSkipped),
            filesFailed: asCount(result.discovery?.filesFailed),
            backupOk: result.backup?.status === "created" || result.backup?.status === "already-today",
            reportsForThisAccount: asCount(result.sources?.forYou?.reports),
            reportsNotLinked: asCount(result.sources?.notLinked?.reports),
            unreadableSources: asCount(result.sources?.unreadable),
          };
        }
      }
    }
  } catch (error) {
    console.warn("Could not read the recovery status:", error);
  }

  return { unassignedReports, desktop };
};

/** Asks the desktop app to run the recovery check again now. Returns whether one was started. */
export const requestRecoveryScan = async (): Promise<boolean> => {
  try {
    const result = await getRecoveryBridge()?.scan?.();
    return Boolean(result?.ok && result.started);
  } catch (error) {
    console.warn("Could not start the recovery check:", error);
    return false;
  }
};

export type AcceptOfferResult =
  | { status: "imported"; imported: number }
  /** The person declined the desktop app's confirmation dialog. Nothing was read or changed. */
  | { status: "declined" };

/**
 * Performs an offer the user asked for. The desktop app itself asks for the ownership
 * confirmation in a native dialog while serving the records (the page cannot skip it) and returns
 * them only if it is accepted. Eligibility is re-checked there, so a stale offer cannot be used by
 * a different account.
 */
export const acceptHistoryOffer = async (offer: HistoryOffer): Promise<AcceptOfferResult> => {
  const ownerId = await getCurrentOwnerId();
  if (ownerId === GUEST_OWNER_ID) {
    throw new Error("Recovered history can only be added to a signed-in account.");
  }

  const bridge = getRecoveryBridge();
  if (!bridge?.fetch) {
    throw new Error("Recovered history is not available in this app.");
  }
  const fetched = await bridge.fetch(ownerId, offer.sourceId);
  if (fetched?.code === "declined") {
    return { status: "declined" };
  }
  if (!fetched?.ok || typeof fetched.reportsRaw !== "string") {
    throw new Error("The recovered history is no longer available for this account.");
  }

  const result = await importRecoveredHistory(ownerId, {
    reportsRaw: fetched.reportsRaw,
    groupsRaw: typeof fetched.groupsRaw === "string" ? fetched.groupsRaw : null,
    reportGroupsRaw: typeof fetched.reportGroupsRaw === "string" ? fetched.reportGroupsRaw : null,
  });

  // Best effort. If this does not happen the same source is offered again, and importing it again
  // is harmless because records are de-duplicated by id.
  try {
    await bridge.markImported?.(ownerId, offer.sourceId, result.imported + result.alreadyPresent);
  } catch (error) {
    console.warn("Could not record the import:", error);
  }

  return { status: "imported", imported: result.imported };
};
