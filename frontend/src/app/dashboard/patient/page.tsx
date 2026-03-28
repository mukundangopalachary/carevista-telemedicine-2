"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Mic, MicOff, ShieldCheck, Stethoscope, TriangleAlert } from "lucide-react";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { getStoreRecords, setStoreRecord } from "@/lib/indexedDb";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { getSpeechRecognitionLanguageTag } from "@/lib/language";
import { Navbar } from "@/components/Navbar";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";
const MAX_TEXT_LENGTH = 2000;

type SymptomRecord = {
  id: string;
  language: string;
  input_mode: "voice" | "text";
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

type ConsentRecord = {
  recording: boolean;
  sharing: boolean;
  transcription: boolean;
  updated_at: string;
};

export default function PatientDashboard() {
  const { currentUser, loading, logout } = useAuth();
  const router = useRouter();
  const { availableLanguages, selectedLanguage, selectedLanguageLabel } =
    useLanguage();
  const [textInput, setTextInput] = useState("");
  const [selectedResult, setSelectedResult] = useState<SymptomRecord | null>(null);
  const [history, setHistory] = useState<SymptomRecord[]>([]);
  const [consent, setConsent] = useState({
    recording: false,
    transcription: false,
    sharing: false,
  });
  const [submitState, setSubmitState] = useState<{
    error: string | null;
    isSaving: boolean;
    success: string | null;
  }>({
    error: null,
    isSaving: false,
    success: null,
  });

  const selectedLanguageTag = useMemo(() => {
    return getSpeechRecognitionLanguageTag(selectedLanguage);
  }, [selectedLanguage]);

  const {
    error: voiceError,
    isListening,
    isSupported,
    resetTranscript,
    secondsLeft,
    startListening,
    stopListening,
    transcript,
  } = useVoiceInput(selectedLanguageTag);

  useEffect(() => {
    if (!loading && !currentUser) {
      router.push("/auth/patient");
    }
  }, [currentUser, loading, router]);

  useEffect(() => {
    let isActive = true;

    const loadLocalData = async () => {
      const [savedSymptoms, savedConsents] = await Promise.all([
        getStoreRecords<SymptomRecord>("symptoms"),
        getStoreRecords<ConsentRecord>("consents"),
      ]);

      if (!isActive) {
        return;
      }

      const orderedSymptoms = [...savedSymptoms].sort((left, right) =>
        right.created_at.localeCompare(left.created_at)
      );

      setHistory(orderedSymptoms);
      setSelectedResult(orderedSymptoms[0] || null);

      const latestConsent = [...savedConsents].sort((left, right) =>
        right.updated_at.localeCompare(left.updated_at)
      )[0];

      if (latestConsent) {
        setConsent({
          recording: latestConsent.recording,
          transcription: latestConsent.transcription,
          sharing: latestConsent.sharing,
        });
      }
    };

    void loadLocalData();

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (!transcript) {
      return;
    }

    setTextInput(transcript.slice(0, MAX_TEXT_LENGTH));
  }, [transcript]);

  const handleSignOut = async () => {
    await logout();
    router.push("/");
  };

  const toggleConsent = async (
    consentKey: "recording" | "transcription" | "sharing"
  ) => {
    const nextConsent = {
      ...consent,
      [consentKey]: !consent[consentKey],
    };

    setConsent(nextConsent);
    await setStoreRecord("consents", "latest", {
      ...nextConsent,
      updated_at: new Date().toISOString(),
    });
  };

  const handleVoiceToggle = () => {
    setSubmitState((current) => ({ ...current, error: null, success: null }));

    if (!consent.recording || !consent.transcription) {
      setSubmitState((current) => ({
        ...current,
        error: "Recording and transcription consent are required before voice input.",
      }));
      return;
    }

    if (isListening) {
      stopListening();
      return;
    }

    resetTranscript();
    startListening();
  };

  const handleSubmit = async () => {
    const trimmedText = textInput.trim();

    if (!trimmedText) {
      setSubmitState({
        error: "Enter symptoms by voice or text before processing.",
        isSaving: false,
        success: null,
      });
      return;
    }

    if (!consent.transcription) {
      setSubmitState({
        error: "Transcription consent is required before processing symptoms.",
        isSaving: false,
        success: null,
      });
      return;
    }

    setSubmitState({
      error: null,
      isSaving: true,
      success: null,
    });

    try {
      const idToken = await auth.currentUser?.getIdToken();

      if (!idToken) {
        throw new Error("Patient session expired. Sign in again.");
      }

      const inputMode = transcript.trim() ? "voice" : "text";
      const response = await fetch(`${API_BASE_URL}/api/patient/symptoms`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          language: selectedLanguage,
          input_mode: inputMode,
          raw_transcript: trimmedText,
          consent,
        }),
      });

      const data = (await response.json()) as SymptomRecord | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Symptom processing failed."
        );
      }

      const symptomRecord = data as SymptomRecord;
      await setStoreRecord("symptoms", symptomRecord.id, symptomRecord);
      setHistory((current) => [symptomRecord, ...current]);
      setSelectedResult(symptomRecord);
      setSubmitState({
        error: null,
        isSaving: false,
        success: "Symptoms processed and saved.",
      });
    } catch (error) {
      setSubmitState({
        error: error instanceof Error ? error.message : "Symptom processing failed.",
        isSaving: false,
        success: null,
      });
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
        <div className="mb-10 flex flex-col gap-6 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-5">
            {currentUser.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt="Profile"
                className="h-16 w-16 rounded-full border-2 border-primary object-cover shadow-md"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-2xl font-bold text-white">
                {currentUser.displayName?.charAt(0) ||
                  currentUser.email?.charAt(0) ||
                  "P"}
              </div>
            )}

            <div>
              <h1 className="text-3xl font-extrabold text-foreground">
                Welcome, {currentUser.displayName || "Patient"}
              </h1>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Authenticated with Google. Intake language: {selectedLanguageLabel}
              </p>
            </div>
          </div>

          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 rounded-xl bg-red-50 px-5 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/40"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>

        <div className="grid gap-8 xl:grid-cols-[1.15fr_0.85fr]">
          <section className="space-y-6">
            <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-start gap-4">
                <div className="rounded-2xl bg-blue-50 p-3 text-blue-500 dark:bg-blue-950/30">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-foreground">
                    Consent Controls
                  </h2>
                  <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                    Explicit consent is required before voice recording,
                    transcription, and data sharing.
                  </p>
                </div>
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-3">
                {(
                  [
                    ["recording", "Recording", "Required for Web Speech voice capture."],
                    ["transcription", "Transcription", "Required before AI-assisted structuring."],
                    ["sharing", "Data Sharing", "Allows later doctor-side sharing workflows."],
                  ] as const
                ).map(([key, label, helper]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => void toggleConsent(key)}
                    className={`rounded-2xl border p-5 text-left transition-colors ${
                      consent[key]
                        ? "border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30"
                        : "border-gray-200 bg-slate-50 dark:border-gray-700 dark:bg-slate-900/60"
                    }`}
                  >
                    <p className="text-sm font-semibold text-foreground">{label}</p>
                    <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {helper}
                    </p>
                    <p className="mt-4 text-sm font-semibold">
                      {consent[key] ? "Consented" : "Not Consented"}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 className="text-2xl font-bold text-foreground">
                    Symptom Intake
                  </h2>
                  <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                    Use Web Speech API for up to 60 seconds of voice capture, or
                    type symptoms manually up to 2000 characters.
                  </p>
                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    STT languages currently supported here: English, Hindi, Tamil.
                    Other UI languages will fall back to English speech recognition.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleVoiceToggle}
                  disabled={!isSupported}
                  className={`inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold transition-colors ${
                    isListening
                      ? "bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
                      : "bg-primary text-white hover:bg-teal-700"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {isListening
                    ? `Stop Recording (${secondsLeft}s)`
                    : isSupported
                      ? "Start Voice Recording"
                      : "Voice Input Unsupported"}
                </button>
              </div>

              {voiceError ? (
                <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                  {voiceError}
                </div>
              ) : null}

              <div className="mt-6">
                <label className="text-sm font-semibold text-foreground">
                  Raw Transcript / Text Input
                </label>
                <textarea
                  value={textInput}
                  onChange={(event) =>
                    setTextInput(event.target.value.slice(0, MAX_TEXT_LENGTH))
                  }
                  rows={8}
                  placeholder="Describe symptoms here. Example: fever and cough for three days."
                  className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-4 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                />
                <div className="mt-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                  <span>Current input language: {selectedLanguageLabel}</span>
                  <span>{textInput.length} / {MAX_TEXT_LENGTH}</span>
                </div>
              </div>

              {submitState.error ? (
                <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                  {submitState.error}
                </div>
              ) : null}

              {submitState.success ? (
                <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                  {submitState.success}
                </div>
              ) : null}

              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitState.isSaving}
                  className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Stethoscope className="h-4 w-4" />
                  {submitState.isSaving ? "Processing..." : "Process Symptoms"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTextInput("");
                    resetTranscript();
                    setSubmitState({ error: null, isSaving: false, success: null });
                  }}
                  className="rounded-2xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-slate-700"
                >
                  Clear Draft
                </button>
              </div>
            </div>
          </section>

          <section className="space-y-6">
            <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <h2 className="text-2xl font-bold text-foreground">
                Structured Output
              </h2>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                AI assistance is limited to structuring, summarizing, and triage support. It does not diagnose or prescribe.
              </p>

              {selectedResult ? (
                <div className="mt-6 space-y-5">
                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Raw Transcript
                    </p>
                    <p className="mt-3 text-sm leading-6 text-foreground">
                      {selectedResult.raw_transcript}
                    </p>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                        Symptoms
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {selectedResult.structured_summary.symptoms.map((symptom) => (
                          <span
                            key={symptom}
                            className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-600 dark:bg-blue-950/30 dark:text-blue-300"
                          >
                            {symptom}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                        Duration
                      </p>
                      <p className="mt-3 text-sm font-semibold text-foreground">
                        {selectedResult.structured_summary.duration}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Safety Note
                    </p>
                    <p className="mt-3 text-sm leading-6 text-foreground">
                      {selectedResult.structured_summary.notes}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-6 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  No symptom summary yet. Submit voice or text symptoms to generate the first structured output.
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-start gap-4">
                <div className="rounded-2xl bg-amber-50 p-3 text-amber-500 dark:bg-amber-950/30">
                  <TriangleAlert className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-foreground">
                    Triage Visibility
                  </h2>
                  <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                    This is a rule-based urgency signal to help queue care, and a doctor can override it later.
                  </p>
                </div>
              </div>

              {selectedResult ? (
                <div className="mt-6">
                  <span
                    className={`inline-flex rounded-full px-4 py-2 text-sm font-semibold ${
                      selectedResult.triage.level === "HIGH"
                        ? "bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300"
                        : selectedResult.triage.level === "MEDIUM"
                          ? "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-300"
                          : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-300"
                    }`}
                  >
                    {selectedResult.triage.level} PRIORITY
                  </span>
                  <p className="mt-4 text-sm leading-6 text-foreground">
                    {selectedResult.triage.explanation}
                  </p>
                </div>
              ) : (
                <div className="mt-6 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  Triage will appear after symptom processing.
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <h2 className="text-2xl font-bold text-foreground">
                Symptom Timeline
              </h2>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                Each processed symptom entry is added here in reverse chronological order and kept in IndexedDB for this browser.
              </p>

              <div className="mt-6 space-y-3">
                {history.length ? (
                  history.slice(0, 5).map((record) => (
                    <button
                      key={record.id}
                      type="button"
                      onClick={() => setSelectedResult(record)}
                      className="w-full rounded-2xl border border-gray-100 bg-slate-50 p-4 text-left transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <p className="text-sm font-semibold text-foreground">
                          {record.structured_summary.symptoms.join(", ")}
                        </p>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {new Date(record.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm text-gray-500 dark:text-gray-400">
                        {record.raw_transcript}
                      </p>
                    </button>
                  ))
                ) : (
                  <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                    No symptom timeline entries yet.
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
