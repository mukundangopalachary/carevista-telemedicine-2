export type InstitutionSession = {
  id: string;
  organization_name: string;
  registration_id: string;
  location: string;
  role: string;
  verification_status: string;
  created_at: string;
};

export type WorkerSession = {
  id: string;
  worker_name: string;
  worker_id: string;
  institution_id: string;
  institution_registration_id: string;
  role: string;
  created_at: string;
};

const INSTITUTION_SESSION_KEY = "carevista:institution-session";
const WORKER_SESSION_KEY = "carevista:worker-session";

function readSession<T>(key: string): T | null {
  if (typeof window === "undefined") {
    return null;
  }

  const rawSession = window.localStorage.getItem(key);
  if (!rawSession) {
    return null;
  }

  try {
    return JSON.parse(rawSession) as T;
  } catch {
    window.localStorage.removeItem(key);
    return null;
  }
}

export function getInstitutionSession() {
  return readSession<InstitutionSession>(INSTITUTION_SESSION_KEY);
}

export function setInstitutionSession(session: InstitutionSession) {
  window.localStorage.setItem(
    INSTITUTION_SESSION_KEY,
    JSON.stringify(session)
  );
}

export function clearInstitutionSession() {
  window.localStorage.removeItem(INSTITUTION_SESSION_KEY);
}

export function getWorkerSession() {
  return readSession<WorkerSession>(WORKER_SESSION_KEY);
}

export function setWorkerSession(session: WorkerSession) {
  window.localStorage.setItem(WORKER_SESSION_KEY, JSON.stringify(session));
}

export function clearWorkerSession() {
  window.localStorage.removeItem(WORKER_SESSION_KEY);
}
