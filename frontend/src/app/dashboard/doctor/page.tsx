"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  FileHeart,
  Loader2,
  LogOut,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  clearDoctorSession,
  getDoctorSession,
  type DoctorSession,
} from "@/lib/doctorSession";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type DoctorTimelineEntry = {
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
    level: "LOW" | "MEDIUM" | "HIGH";
    explanation: string;
  };
  created_at: string;
};

type DoctorPatientOverview = {
  uid: string;
  name: string;
  email: string;
  photo_url: string | null;
  created_at: string;
  timeframe_days: number;
  summary_text: string;
  summary_source: "huggingface" | "fallback";
  summary_model: string | null;
  highest_triage: "LOW" | "MEDIUM" | "HIGH";
  last_entry_at: string;
  recent_entries: DoctorTimelineEntry[];
};

type WeeklyOverviewResponse = {
  generated_at: string;
  timeframe_days: number;
  patients: DoctorPatientOverview[];
};

function getTriageBadgeClass(level: DoctorPatientOverview["highest_triage"]) {
  if (level === "HIGH") {
    return "bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300";
  }

  if (level === "MEDIUM") {
    return "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-300";
  }

  return "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-300";
}

export default function DoctorDashboardPage() {
  const router = useRouter();
  const [doctor, setDoctor] = useState<DoctorSession | null>(null);
  const [patients, setPatients] = useState<DoctorPatientOverview[]>([]);
  const [timeframeDays, setTimeframeDays] = useState(7);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loadingPatients, setLoadingPatients] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const session = getDoctorSession();

    if (!session) {
      router.push("/auth/doctor");
      return;
    }

    setDoctor(session);
  }, [router]);

  useEffect(() => {
    if (!doctor) {
      return;
    }

    let isActive = true;

    const loadWeeklyOverview = async () => {
      setLoadingPatients(true);
      setError(null);

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/doctor/patients/weekly-overview`,
          {
            headers: {
              "X-Doctor-Registration-Number": doctor.registration_number,
            },
          }
        );

        const data =
          (await response.json()) as WeeklyOverviewResponse | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Doctor weekly overview could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const overview = data as WeeklyOverviewResponse;
        setPatients(overview.patients);
        setTimeframeDays(overview.timeframe_days);
        setGeneratedAt(overview.generated_at);
      } catch (fetchError) {
        if (!isActive) {
          return;
        }

        setError(
          fetchError instanceof Error
            ? fetchError.message
            : "Doctor weekly overview could not be loaded."
        );
      } finally {
        if (isActive) {
          setLoadingPatients(false);
        }
      }
    };

    void loadWeeklyOverview();

    return () => {
      isActive = false;
    };
  }, [doctor]);

  const handleLogout = () => {
    clearDoctorSession();
    router.push("/auth/doctor");
  };

  if (!doctor) {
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
        <div className="flex flex-col gap-6 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
              Doctor Dashboard
            </p>
            <h1 className="mt-2 text-4xl font-extrabold text-foreground">
              Dr. {doctor.name}
            </h1>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
              Registration Number: {doctor.registration_number}
            </p>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Reviewing patient-shared symptom timelines for the last {timeframeDays} days.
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

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Account Active
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Doctor login is verified and the dashboard can query backend patient summaries.
            </p>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-500 dark:bg-blue-950/30">
              <CalendarClock className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Timeline Window
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Every patient card aggregates shared symptom logs submitted in the most recent {timeframeDays}-day window.
            </p>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-50 text-violet-500 dark:bg-violet-950/30">
              <FileHeart className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Backend Summary
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Weekly recaps are generated in the backend through Hugging Face when configured, with a deterministic fallback when unavailable.
            </p>
          </div>
        </div>

        <section className="mt-8 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-primary">
                Patient Timeline Review
              </p>
              <h2 className="mt-2 text-3xl font-extrabold text-foreground">
                Shared symptom history
              </h2>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Only symptom records with patient sharing consent are shown here.
              </p>
            </div>

            {generatedAt ? (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Refreshed {new Date(generatedAt).toLocaleString()}
              </p>
            ) : null}
          </div>

          {loadingPatients ? (
            <div className="mt-8 flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading doctor view for recent patient timelines.
            </div>
          ) : null}

          {!loadingPatients && error ? (
            <div className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          ) : null}

          {!loadingPatients && !error && !patients.length ? (
            <div className="mt-8 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
              No patient has shared symptom logs in the last {timeframeDays} days yet.
            </div>
          ) : null}

          {!loadingPatients && !error && patients.length ? (
            <div className="mt-8 space-y-6">
              {patients.map((patient) => (
                <article
                  key={patient.uid}
                  className="rounded-3xl border border-gray-100 bg-slate-50 p-6 dark:border-gray-700 dark:bg-slate-900/60"
                >
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <h3 className="text-2xl font-bold text-foreground">
                        {patient.name || "Patient"}
                      </h3>
                      <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                        {patient.email}
                      </p>
                      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Latest shared log: {new Date(patient.last_entry_at).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <span
                        className={`inline-flex rounded-full px-4 py-2 text-sm font-semibold ${getTriageBadgeClass(
                          patient.highest_triage
                        )}`}
                      >
                        {patient.highest_triage} PRIORITY
                      </span>
                      <span className="inline-flex rounded-full bg-white px-4 py-2 text-sm font-semibold text-foreground dark:bg-slate-800">
                        {patient.recent_entries.length} logs / {patient.timeframe_days} days
                      </span>
                    </div>
                  </div>

                  <div className="mt-6 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
                    <section className="rounded-2xl border border-gray-100 bg-white p-5 dark:border-gray-700 dark:bg-slate-800">
                      <div className="flex items-center gap-3">
                        <div className="rounded-2xl bg-blue-50 p-2 text-blue-500 dark:bg-blue-950/30">
                          <Stethoscope className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="text-lg font-bold text-foreground">
                            Weekly summary
                          </h4>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            Source: {patient.summary_source === "huggingface" ? patient.summary_model || "Hugging Face" : "Backend fallback"}
                          </p>
                        </div>
                      </div>

                      <p className="mt-4 text-sm leading-7 text-foreground">
                        {patient.summary_text}
                      </p>
                    </section>

                    <section className="rounded-2xl border border-gray-100 bg-white p-5 dark:border-gray-700 dark:bg-slate-800">
                      <div className="flex items-center gap-3">
                        <div className="rounded-2xl bg-emerald-50 p-2 text-emerald-500 dark:bg-emerald-950/30">
                          <CalendarClock className="h-5 w-5" />
                        </div>
                        <div>
                          <h4 className="text-lg font-bold text-foreground">
                            Timeline
                          </h4>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            Recent shared symptom records in reverse chronological order.
                          </p>
                        </div>
                      </div>

                      <div className="mt-5 space-y-4">
                        {patient.recent_entries.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-2xl border border-gray-100 p-4 dark:border-gray-700"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <p className="text-sm font-semibold text-foreground">
                                {new Date(entry.created_at).toLocaleString()}
                              </p>
                              <span
                                className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${getTriageBadgeClass(
                                  entry.triage.level
                                )}`}
                              >
                                {entry.triage.level}
                              </span>
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              {entry.structured_summary.symptoms.map((symptom) => (
                                <span
                                  key={`${entry.id}-${symptom}`}
                                  className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-600 dark:bg-blue-950/30 dark:text-blue-300"
                                >
                                  {symptom}
                                </span>
                              ))}
                            </div>

                            <p className="mt-3 text-sm leading-6 text-foreground">
                              {entry.raw_transcript}
                            </p>
                            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                              Duration: {entry.structured_summary.duration} • Severity: {entry.structured_summary.severity} • Input: {entry.input_mode}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
