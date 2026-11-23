export interface HealthReport {
  id: string;
  userName: string;
  userEmail?: string;
  title: string;
  reportData: string;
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
  sync_status?: "local" | "pending" | "synced" | "conflict";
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
  sync_status?: "local" | "pending" | "synced" | "conflict";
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
