/**
 * Where a stored report, group or link is in the sync with the server. "quarantined": the server permanently refused the
 * change; it is kept locally for recovery (markMutationBatchQuarantined in reportSyncStorage.ts).
 */
export type SyncStatus = "local" | "pending" | "synced" | "conflict" | "quarantined";

export interface HealthReport {
  id: string;
  // Optional: the rows the app actually holds (SQLite and web storage) are snake_case (user_name, report_data below), so
  // nothing supplies these two camelCase names and nothing reads them from a stored report.
  userName?: string;
  userEmail?: string;
  title: string;
  reportData?: string;
  date: string;
  createdAt?: string;
  groupIds?: string[];

  // SQLite/web row compatibility (some screens use snake_case fields).
  user_id?: string;
  user_name?: string;
  user_email?: string;
  report_data?: string; // JSON string
  answers?: string; // JSON string
  created_at?: string;
  server_version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  sync_status?: SyncStatus;
  last_mutation_id?: string | null;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  createdAt?: string;
  reports?: HealthReport[];
  owner_id?: string;
  server_version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  sync_status?: SyncStatus;
  last_mutation_id?: string | null;
}

// Interface for the health metrics data structure
export interface HealthMetrics {
  name: string;
  height: string;
  age: string;
  healthAge: string;
  potentialAge: string;
  gender: string;
  weight: string;
  bloodGlucose: string;
  /** Current records may store both readings in selectedGlucoseUnit; absent on historical records. */
  bloodGlucoseFasting?: string;
  bloodGlucosePostMeal?: string;
  bloodPressure: string;
  fasting: boolean;
  bloodPressureSys: string;
  bloodPressureDia: string;
  bloodGlucose_mg: string;
  bloodGlucose_mmol: string;
  blood_glucose_mmol_points: string;
  selectedGlucoseUnit: string;
  selectedWeightUnit: string;
  selectedHeightUnit: string;
  heightValue: string;
  weightValue: string;
}
