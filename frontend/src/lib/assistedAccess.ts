const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

export type AssistedSessionSummary = {
  id: string;
  patient_uid: string;
  patient_name: string;
  patient_email: string;
  institution_registration_id: string;
  worker_account_id: string;
  worker_name: string;
  status: "active" | "revoked" | "expired";
  consent_mode: "voice" | "text";
  consent_language: string;
  consent_statement: string;
  created_at: string;
  expires_at: string;
  last_activity_at: string;
  remaining_seconds: number;
  extension_count: number;
};

export type AssistedAuditItem = {
  id: string;
  action: string;
  actor_role: string;
  actor_id: string;
  timestamp: string;
  details: Record<string, unknown>;
};

export type ConsultationSummary = {
  consultation_request_id: string;
  patient_uid: string;
  patient_name: string;
  patient_email: string;
  patient_age: number | null;
  doctor_registration_number: string;
  doctor_name: string;
  status: string;
  created_at: string;
  updated_at: string | null;
  chat_enabled: boolean;
  call_room_id: string | null;
  call_room_url: string | null;
  prescription_available: boolean;
  prescription_created_at: string | null;
};

export type AssistedSessionDetail = AssistedSessionSummary & {
  patient_age: number | null;
  patient_photo_url: string | null;
  latest_consultations: ConsultationSummary[];
  recent_audit: AssistedAuditItem[];
};

export type DoctorDirectoryEntry = {
  id: string;
  name: string;
  registration_number: string;
  specialty: string | null;
  bio: string | null;
  location: string | null;
  availability_note: string | null;
};

export type SymptomResponse = {
  id: string;
  language: string;
  input_mode: string;
  raw_transcript: string;
  structured_summary: {
    symptoms: string[];
    duration: string;
    severity: string;
    notes: string;
  };
  triage: {
    level: string;
    explanation: string;
  };
  created_at: string;
};

export type ChatResponse = {
  session_id: string;
  session_created_at: string;
  session_updated_at: string;
  reply: {
    id: string;
    role: string;
    content: string;
    created_at: string;
  };
  extracted_symptom_entry: SymptomResponse | null;
};

export type CrowdfundingResource = {
  id: string;
  title: string;
  description: string;
  url: string;
};

export type AssistedAccessOtpResponse = {
  otp_request_id: string;
  patient_email: string;
  expires_at: string;
  otp: string;
};

export function formatRemaining(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${remainder}s`;
}

export { API_BASE_URL };
