"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3, Loader2, ShieldOff, ShieldCheck } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/contexts/AuthContext";
import { auth } from "@/lib/firebase";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type AssistedSessionSummary = {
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

function formatRemaining(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${remainder}s`;
}

export default function AssistedAccessPage() {
  const router = useRouter();
  const { currentUser, loading } = useAuth();
  const [sessions, setSessions] = useState<AssistedSessionSummary[]>([]);
  const [pageState, setPageState] = useState({
    error: null as string | null,
    success: null as string | null,
    isLoading: true,
  });

  useEffect(() => {
    if (!loading && !currentUser) {
      router.push("/auth/patient");
    }
  }, [currentUser, loading, router]);

  const getIdToken = async () => {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) {
      throw new Error("Patient session expired. Sign in again.");
    }
    return idToken;
  };

  const loadSessions = async () => {
    setPageState((current) => ({
      ...current,
      error: null,
      isLoading: true,
    }));

    try {
      const idToken = await getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/patient/assisted-access/sessions`, {
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = (await response.json()) as
        | { sessions: AssistedSessionSummary[]; detail?: string }
        | { detail?: string };
      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Assisted access sessions could not be loaded."
        );
      }
      setSessions((data as { sessions: AssistedSessionSummary[] }).sessions);
      setPageState((current) => ({
        ...current,
        isLoading: false,
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? error.message
            : "Assisted access sessions could not be loaded.",
        isLoading: false,
      }));
    }
  };

  useEffect(() => {
    if (!currentUser) {
      return;
    }
    void loadSessions();
  }, [currentUser]);

  const revokeSession = async (sessionId: string) => {
    try {
      const idToken = await getIdToken();
      const response = await fetch(
        `${API_BASE_URL}/api/patient/assisted-access/sessions/${sessionId}/revoke`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            reason: "Patient revoked worker access.",
          }),
        }
      );
      const data = (await response.json()) as
        | AssistedSessionSummary
        | { detail?: string };
      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Session could not be revoked."
        );
      }
      setSessions((current) =>
        current.map((session) => (session.id === sessionId ? (data as AssistedSessionSummary) : session))
      );
      setPageState((current) => ({
        ...current,
        success: "Worker access revoked immediately.",
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Session could not be revoked.",
      }));
    }
  };

  if (loading || !currentUser) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background bg-grid-pattern flex flex-col transition-colors duration-300">
      <Navbar />

      <main className="flex-1 px-8 py-12 md:px-24">
        <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
            Assisted Access
          </p>
          <h1 className="mt-2 text-4xl font-extrabold text-foreground">
            Worker consent control
          </h1>
          <p className="mt-3 max-w-3xl text-sm text-gray-500 dark:text-gray-400">
            View all temporary worker access sessions tied to your account. You can revoke any active session immediately.
          </p>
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

        <section className="mt-8 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          {pageState.isLoading ? (
            <div className="flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading assisted access sessions...
            </div>
          ) : null}

          {!pageState.isLoading && !sessions.length ? (
            <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              No worker sessions are attached to your account right now.
            </div>
          ) : null}

          {!pageState.isLoading && sessions.length ? (
            <div className="space-y-4">
              {sessions.map((session) => (
                <div
                  key={session.id}
                  className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60"
                >
                  <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="text-lg font-bold text-foreground">
                        {session.worker_name}
                      </p>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Institution: {session.institution_registration_id}
                      </p>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Consent: {session.consent_mode} in {session.consent_language}
                      </p>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Statement: {session.consent_statement}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-gray-700 dark:bg-slate-800 dark:text-gray-200">
                        <Clock3 className="h-4 w-4" />
                        {formatRemaining(session.remaining_seconds)}
                      </span>
                      <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-gray-700 dark:bg-slate-800 dark:text-gray-200">
                        <ShieldCheck className="h-4 w-4" />
                        {session.status.toUpperCase()}
                      </span>
                      {session.status === "active" ? (
                        <button
                          type="button"
                          onClick={() => void revokeSession(session.id)}
                          className="inline-flex items-center gap-2 rounded-2xl bg-red-50 px-4 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
                        >
                          <ShieldOff className="h-4 w-4" />
                          Revoke
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
