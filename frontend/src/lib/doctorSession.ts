export type DoctorSession = {
  id: string;
  name: string;
  registration_number: string;
  role: string;
  created_at: string;
  specialty?: string | null;
  bio?: string | null;
  location?: string | null;
  availability_note?: string | null;
};

const DOCTOR_SESSION_KEY = "carevista:doctor-session";

export function getDoctorSession(): DoctorSession | null {
  if (typeof window === "undefined") {
    return null;
  }

  const rawSession = window.localStorage.getItem(DOCTOR_SESSION_KEY);

  if (!rawSession) {
    return null;
  }

  try {
    return JSON.parse(rawSession) as DoctorSession;
  } catch {
    window.localStorage.removeItem(DOCTOR_SESSION_KEY);
    return null;
  }
}

export function setDoctorSession(session: DoctorSession) {
  window.localStorage.setItem(DOCTOR_SESSION_KEY, JSON.stringify(session));
}

export function clearDoctorSession() {
  window.localStorage.removeItem(DOCTOR_SESSION_KEY);
}
