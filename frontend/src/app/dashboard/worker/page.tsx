"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut, Mail, ShieldCheck } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  clearWorkerSession,
  getWorkerSession,
  type WorkerSession,
} from "@/lib/assistedAccessSession";
import {
  API_BASE_URL,
  formatRemaining,
  type AssistedAccessOtpResponse,
  type AssistedSessionSummary,
} from "@/lib/assistedAccess";

type StartFormState = {
  patientIdentifier: string;
  consentMode: "voice" | "text";
  consentLanguage: string;
  consentStatement: string;
  otp: string;
  otpRequestId: string;
  otpSentTo: string;
};

export default function WorkerDashboardPage() {
  const router = useRouter();
  const [worker, setWorker] = useState<WorkerSession | null>(null);
  const [sessions, setSessions] = useState<AssistedSessionSummary[]>([]);
  const [startForm, setStartForm] = useState<StartFormState>({
    patientIdentifier: "",
    consentMode: "voice",
    consentLanguage: "en",
    consentStatement: "",
    otp: "",
    otpRequestId: "",
    otpSentTo: "",
  });
  const [pageState, setPageState] = useState({
    error: null as string | null,
    success: null as string | null,
    isLoadingSessions: true,
    isSendingOtp: false,
    isStartingSession: false,
  });

  useEffect(() => {
    const session = getWorkerSession();
    if (!session) {
      router.push("/auth/institution");
      return;
    }
    setWorker(session);
  }, [router]);

  useEffect(() => {
    if (!worker) {
      return;
    }

    let isActive = true;
    const loadSessions = async () => {
      setPageState((current) => ({
        ...current,
        error: null,
        isLoadingSessions: true,
      }));

      try {
        const response = await fetch(`${API_BASE_URL}/api/worker/assisted-access/sessions`, {
          headers: {
            "X-Worker-Account-Id": worker.id,
          },
        });
        const data = (await response.json()) as
          | { sessions: AssistedSessionSummary[]; detail?: string }
          | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Assisted sessions could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        setSessions((data as { sessions: AssistedSessionSummary[] }).sessions);
        setPageState((current) => ({
          ...current,
          isLoadingSessions: false,
        }));
      } catch (error) {
        if (!isActive) {
          return;
        }
        setPageState((current) => ({
          ...current,
          error:
            error instanceof Error
              ? error.message
              : "Assisted sessions could not be loaded.",
          isLoadingSessions: false,
        }));
      }
    };

    void loadSessions();
    const intervalId = window.setInterval(() => {
      void loadSessions();
    }, 15000);

    return () => {
      isActive = false;
      window.clearInterval(intervalId);
    };
  }, [worker]);

  const handleLogout = () => {
    clearWorkerSession();
    router.push("/auth/institution");
  };

  const requestOtp = async () => {
    if (!worker || !startForm.patientIdentifier.trim()) {
      setPageState((current) => ({
        ...current,
        error: "Enter the patient UID or email before sending OTP.",
      }));
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isSendingOtp: true,
    }));

    try {
      const otpResponse = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/otp/request`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            patient_identifier: startForm.patientIdentifier.trim(),
          }),
        }
      );
      const otpData = (await otpResponse.json()) as
        | AssistedAccessOtpResponse
        | { detail?: string };

      if (!otpResponse.ok) {
        throw new Error(
          "detail" in otpData && otpData.detail
            ? otpData.detail
            : "OTP request could not be created."
        );
      }

      const generatedOtp = otpData as AssistedAccessOtpResponse;
      const mailResponse = await fetch("/api/assisted-access-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          patientEmail: generatedOtp.patient_email,
          otp: generatedOtp.otp,
          workerName: worker.worker_name,
          institutionName: worker.institution_registration_id,
        }),
      });
      const mailData = (await mailResponse.json()) as { detail?: string };
      if (!mailResponse.ok) {
        throw new Error(mailData.detail || "OTP email could not be sent.");
      }

      setStartForm((current) => ({
        ...current,
        otpRequestId: generatedOtp.otp_request_id,
        otpSentTo: generatedOtp.patient_email,
        otp: "",
      }));
      setPageState((current) => ({
        ...current,
        isSendingOtp: false,
        success: `OTP sent to ${generatedOtp.patient_email}. Start the session only after the patient shares that code in person.`,
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "OTP email could not be sent.",
        isSendingOtp: false,
      }));
    }
  };

  const startSession = async () => {
    if (!worker) {
      return;
    }
    if (!startForm.otpRequestId) {
      setPageState((current) => ({
        ...current,
        error: "Send the OTP first, then enter the patient-provided code.",
      }));
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isStartingSession: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/start`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            patient_identifier: startForm.patientIdentifier.trim(),
            consent_mode: startForm.consentMode,
            consent_language: startForm.consentLanguage.trim(),
            consent_statement: startForm.consentStatement.trim(),
            otp_request_id: startForm.otpRequestId,
            otp: startForm.otp.trim(),
          }),
        }
      );
      const data = (await response.json()) as AssistedSessionSummary | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail ? data.detail : "Session could not be started."
        );
      }

      const nextSession = data as AssistedSessionSummary;
      setStartForm({
        patientIdentifier: "",
        consentMode: "voice",
        consentLanguage: "en",
        consentStatement: "",
        otp: "",
        otpRequestId: "",
        otpSentTo: "",
      });
      router.push(`/dashboard/worker/session/${nextSession.id}`);
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Session could not be started.",
        isStartingSession: false,
      }));
    }
  };

  if (!worker) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background bg-grid-pattern transition-colors duration-300">
      <Navbar />

      <main className="px-8 py-12 md:px-24">
        <div className="flex flex-col gap-6 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
              Assisted Access Mode
            </p>
            <h1 className="mt-2 text-4xl font-extrabold text-foreground">
              {worker.worker_name}
            </h1>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
              Worker ID: {worker.worker_id}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Institution: {worker.institution_registration_id}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-2xl bg-red-50 px-5 py-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>

        {pageState.error ? (
          <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
            {pageState.error}
          </div>
        ) : null}

        {pageState.success ? (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
            {pageState.success}
          </div>
        ) : null}

        <div className="mt-8 grid gap-8 xl:grid-cols-[0.95fr_1.05fr]">
          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-blue-50 p-3 text-blue-500 dark:bg-blue-950/30">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-foreground">
                  Start Patient Access
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Access starts only after email OTP and explicit in-person patient consent. Each session expires automatically after 2 hours.
                </p>
              </div>
            </div>

            <div className="mt-6 grid gap-3">
              <input
                value={startForm.patientIdentifier}
                onChange={(event) =>
                  setStartForm((current) => ({
                    ...current,
                    patientIdentifier: event.target.value,
                    otpRequestId: "",
                    otpSentTo: "",
                    otp: "",
                  }))
                }
                placeholder="Patient UID or email"
                className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
              />

              <button
                type="button"
                onClick={() => void requestOtp()}
                disabled={pageState.isSendingOtp}
                className="inline-flex items-center gap-2 self-start rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
              >
                {pageState.isSendingOtp ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4" />
                )}
                Send OTP to Patient Email
              </button>

              {startForm.otpSentTo ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                  OTP sent to {startForm.otpSentTo}. Ask the patient for the code while they are present.
                </div>
              ) : null}

              <div className="grid gap-3 md:grid-cols-2">
                <select
                  value={startForm.consentMode}
                  onChange={(event) =>
                    setStartForm((current) => ({
                      ...current,
                      consentMode: event.target.value as "voice" | "text",
                    }))
                  }
                  className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                >
                  <option value="voice">Voice consent</option>
                  <option value="text">Text consent</option>
                </select>
                <input
                  value={startForm.consentLanguage}
                  onChange={(event) =>
                    setStartForm((current) => ({
                      ...current,
                      consentLanguage: event.target.value,
                    }))
                  }
                  placeholder="Consent language code"
                  className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                />
              </div>

              <textarea
                value={startForm.consentStatement}
                onChange={(event) =>
                  setStartForm((current) => ({
                    ...current,
                    consentStatement: event.target.value,
                  }))
                }
                placeholder="Record the patient's explicit consent in their own language"
                className="min-h-28 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
              />

              <input
                value={startForm.otp}
                onChange={(event) =>
                  setStartForm((current) => ({
                    ...current,
                    otp: event.target.value,
                  }))
                }
                placeholder="Enter the OTP told by the patient"
                className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
              />

              <button
                type="button"
                onClick={() => void startSession()}
                disabled={pageState.isStartingSession}
                className="inline-flex items-center gap-2 self-start rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
              >
                {pageState.isStartingSession ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Start Assisted Session
              </button>
            </div>
          </section>

          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <h2 className="text-2xl font-bold text-foreground">Running Sessions</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Open an existing session workspace. A fresh OTP is still required for any new session with the same patient.
            </p>

            {pageState.isLoadingSessions ? (
              <div className="mt-6 flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading assisted sessions...
              </div>
            ) : null}

            {!pageState.isLoadingSessions && !sessions.length ? (
              <div className="mt-6 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                No patient sessions yet.
              </div>
            ) : null}

            {!pageState.isLoadingSessions && sessions.length ? (
              <div className="mt-6 space-y-3">
                {sessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => router.push(`/dashboard/worker/session/${session.id}`)}
                    className="w-full rounded-2xl border border-gray-100 bg-slate-50 p-5 text-left transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-lg font-bold text-foreground">
                        {session.patient_name}
                      </h3>
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-600 dark:bg-slate-800 dark:text-gray-200">
                        {session.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                      Consent: {session.consent_mode} in {session.consent_language}
                    </p>
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Remaining access: {formatRemaining(session.remaining_seconds)}
                    </p>
                  </button>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
}
