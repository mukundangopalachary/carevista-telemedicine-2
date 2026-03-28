"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  CalendarClock,
  LogOut,
  MessageSquareHeart,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  UserRound,
} from "lucide-react";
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
const MAX_CHAT_MESSAGE_LENGTH = 2000;

type SymptomRecord = {
  id: string;
  language: string;
  input_mode: "voice" | "text" | "chat";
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

type ChatSessionSummary = {
  session_id: string;
  language: string;
  created_at: string;
  updated_at: string;
  last_message_preview: string;
  message_count: number;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  in_medical_scope: boolean;
};

type ChatSessionDetail = {
  session_id: string;
  language: string;
  created_at: string;
  updated_at: string;
  messages: ChatMessage[];
};

type ChatResponse = {
  session_id: string;
  session_created_at: string;
  session_updated_at: string;
  reply: ChatMessage;
  extracted_symptom_entry: SymptomRecord | null;
};

type DashboardSection =
  | "consent"
  | "chat"
  | "intake"
  | "timeline";

function getTriageBadgeClass(level: SymptomRecord["triage"]["level"]) {
  if (level === "HIGH") {
    return "bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300";
  }

  if (level === "MEDIUM") {
    return "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-300";
  }

  return "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-300";
}

export default function PatientDashboard() {
  const { currentUser, loading, logout } = useAuth();
  const router = useRouter();
  const { selectedLanguage, selectedLanguageLabel } = useLanguage();
  const [activeSection, setActiveSection] =
    useState<DashboardSection>("chat");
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
  const [chatInput, setChatInput] = useState("");
  const [chatSessions, setChatSessions] = useState<ChatSessionSummary[]>([]);
  const [selectedChatSessionId, setSelectedChatSessionId] = useState<
    string | null
  >(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatState, setChatState] = useState<{
    error: string | null;
    isLoadingMessages: boolean;
    isSending: boolean;
    success: string | null;
  }>({
    error: null,
    isLoadingMessages: false,
    isSending: false,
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

  const getIdToken = async () => {
    const idToken = await auth.currentUser?.getIdToken();

    if (!idToken) {
      throw new Error("Patient session expired. Sign in again.");
    }

    return idToken;
  };

  const loadChatSessions = async () => {
    const idToken = await getIdToken();
    const response = await fetch(`${API_BASE_URL}/api/patient/chat/sessions`, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });

    const data = (await response.json()) as
      | { sessions: ChatSessionSummary[] }
      | { detail?: string };

    if (!response.ok) {
      throw new Error(
        "detail" in data && data.detail
          ? data.detail
          : "Chat sessions could not be loaded."
      );
    }

    const nextSessions = (data as { sessions: ChatSessionSummary[] }).sessions;
    setChatSessions(nextSessions);

    if (!selectedChatSessionId && nextSessions.length) {
      setSelectedChatSessionId(nextSessions[0].session_id);
    }
  };

  const loadChatSessionDetail = async (sessionId: string) => {
    setChatState((current) => ({
      ...current,
      error: null,
      isLoadingMessages: true,
      success: null,
    }));

    try {
      const idToken = await getIdToken();
      const response = await fetch(
        `${API_BASE_URL}/api/patient/chat/sessions/${sessionId}`,
        {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        }
      );

      const data = (await response.json()) as
        | ChatSessionDetail
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Chat history could not be loaded."
        );
      }

      setChatMessages((data as ChatSessionDetail).messages);
      setSelectedChatSessionId(sessionId);
      setChatState((current) => ({
        ...current,
        error: null,
        isLoadingMessages: false,
      }));
    } catch (error) {
      setChatState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Chat history could not be loaded.",
        isLoadingMessages: false,
      }));
    }
  };

  useEffect(() => {
    if (!currentUser) {
      return;
    }

    void loadChatSessions().catch((error: unknown) => {
      setChatState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Chat sessions could not be loaded.",
      }));
    });
  }, [currentUser]);

  useEffect(() => {
    if (!selectedChatSessionId) {
      setChatMessages([]);
      return;
    }

    void loadChatSessionDetail(selectedChatSessionId);
  }, [selectedChatSessionId]);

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

  const pushSymptomRecord = async (symptomRecord: SymptomRecord) => {
    await setStoreRecord("symptoms", symptomRecord.id, symptomRecord);
    setHistory((current) => {
      const deduped = current.filter((record) => record.id !== symptomRecord.id);
      return [symptomRecord, ...deduped].sort((left, right) =>
        right.created_at.localeCompare(left.created_at)
      );
    });
    setSelectedResult(symptomRecord);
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
      const idToken = await getIdToken();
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
      await pushSymptomRecord(symptomRecord);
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

  const handleStartNewChat = () => {
    setSelectedChatSessionId(null);
    setChatMessages([]);
    setChatInput("");
    setChatState({
      error: null,
      isLoadingMessages: false,
      isSending: false,
      success: "Started a new medical chat.",
    });
  };

  const handleSendChatMessage = async () => {
    const trimmedMessage = chatInput.trim();

    if (!trimmedMessage) {
      setChatState((current) => ({
        ...current,
        error: "Enter a medical question or symptom before sending.",
        success: null,
      }));
      return;
    }

    if (!consent.transcription) {
      setChatState((current) => ({
        ...current,
        error: "Transcription consent is required before using medical chat.",
        success: null,
      }));
      return;
    }

    setChatState((current) => ({
      ...current,
      error: null,
      isSending: true,
      success: null,
    }));

    try {
      const idToken = await getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/patient/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          session_id: selectedChatSessionId,
          language: selectedLanguage,
          message: trimmedMessage,
          consent,
        }),
      });

      const data = (await response.json()) as ChatResponse | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Medical chat could not send your message."
        );
      }

      const chatResponse = data as ChatResponse;
      const userMessage: ChatMessage = {
        id: `local-${Date.now()}`,
        role: "user",
        content: trimmedMessage,
        created_at: chatResponse.session_updated_at,
        in_medical_scope: true,
      };

      setSelectedChatSessionId(chatResponse.session_id);
      setChatMessages((current) => [...current, userMessage, chatResponse.reply]);
      setChatInput("");
      setChatState((current) => ({
        ...current,
        error: null,
        isSending: false,
        success: chatResponse.extracted_symptom_entry
          ? "Chat reply received and symptom timeline updated."
          : "Chat reply received.",
      }));

      await loadChatSessions();

      if (chatResponse.extracted_symptom_entry) {
        await pushSymptomRecord(chatResponse.extracted_symptom_entry);
      }
    } catch (error) {
      setChatState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Medical chat could not send your message.",
        isSending: false,
        success: null,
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

        <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-3xl border border-gray-100 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <p className="px-3 pb-3 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                Patient Features
              </p>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {(
                  [
                    ["consent", "Consent Controls", "Permissions for voice, transcription, and sharing.", ShieldCheck],
                    ["chat", "Medical Chat", "Chat about symptoms and safety questions.", MessageSquareHeart],
                    ["intake", "Symptom Intake", "Manual or voice symptom submission.", Stethoscope],
                    ["timeline", "Symptom Timeline", "Recent entries from chat, text, and voice.", CalendarClock],
                  ] as const
                ).map(([key, label, helper, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveSection(key)}
                    className={`rounded-2xl border p-4 text-left transition-colors ${
                      activeSection === key
                        ? "border-primary bg-teal-50 dark:bg-teal-950/30"
                        : "border-gray-100 bg-slate-50 hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`rounded-2xl p-2 ${
                          activeSection === key
                            ? "bg-white text-primary dark:bg-slate-800"
                            : "bg-white text-gray-500 dark:bg-slate-800 dark:text-gray-300"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground">{label}</p>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          {helper}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </aside>

          <section className="space-y-6">
            {activeSection === "consent" ? (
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
                      ["transcription", "Transcription", "Required before AI-assisted structuring and medical chat."],
                      ["sharing", "Data Sharing", "Allows doctor-side review of chat-derived and manual symptom timelines."],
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
            ) : null}

            {activeSection === "chat" ? (
              <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="rounded-2xl bg-rose-50 p-3 text-rose-500 dark:bg-rose-950/30">
                      <MessageSquareHeart className="h-6 w-6" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold text-foreground">
                        Medical Chat
                      </h2>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Ask only about symptoms, health, medicine safety, and consultation prep. The chatbot does not prescribe medicines.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleStartNewChat}
                    className="rounded-2xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-slate-700"
                  >
                    New Chat
                  </button>
                </div>

                <div className="mt-6 grid gap-5 xl:grid-cols-[0.42fr_0.58fr]">
                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-4 dark:border-gray-700 dark:bg-slate-900/60">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Sessions
                    </p>

                    <div className="mt-4 space-y-3">
                      {chatSessions.length ? (
                        chatSessions.map((session) => (
                          <button
                            key={session.session_id}
                            type="button"
                            onClick={() => setSelectedChatSessionId(session.session_id)}
                            className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                              selectedChatSessionId === session.session_id
                                ? "border-primary bg-white dark:border-primary dark:bg-slate-800"
                                : "border-gray-100 bg-white hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-800 dark:hover:bg-slate-700"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-sm font-semibold text-foreground">
                                {session.language.toUpperCase()} Chat
                              </p>
                              <span className="text-xs text-gray-500 dark:text-gray-400">
                                {session.message_count} msgs
                              </span>
                            </div>
                            <p className="mt-2 line-clamp-2 text-sm text-gray-500 dark:text-gray-400">
                              {session.last_message_preview}
                            </p>
                            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                              {new Date(session.updated_at).toLocaleString()}
                            </p>
                          </button>
                        ))
                      ) : (
                        <div className="rounded-2xl border border-dashed border-gray-200 p-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                          No prior medical chats yet.
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-4 dark:border-gray-700 dark:bg-slate-900/60">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Conversation
                    </p>

                    <div className="mt-4 h-[420px] overflow-y-auto rounded-2xl border border-gray-100 bg-white p-4 dark:border-gray-700 dark:bg-slate-800">
                      {chatState.isLoadingMessages ? (
                        <div className="flex h-full items-center justify-center text-sm text-gray-500 dark:text-gray-400">
                          Loading chat history...
                        </div>
                      ) : chatMessages.length ? (
                        <div className="space-y-4">
                          {chatMessages.map((message) => (
                            <div
                              key={message.id}
                              className={`flex ${
                                message.role === "assistant"
                                  ? "justify-start"
                                  : "justify-end"
                              }`}
                            >
                              <div
                                className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                                  message.role === "assistant"
                                    ? "bg-slate-100 text-foreground dark:bg-slate-700"
                                    : "bg-primary text-white"
                                }`}
                              >
                                <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] opacity-80">
                                  {message.role === "assistant" ? (
                                    <Bot className="h-3.5 w-3.5" />
                                  ) : (
                                    <UserRound className="h-3.5 w-3.5" />
                                  )}
                                  {message.role}
                                </div>
                                <p className="text-sm leading-6">{message.content}</p>
                                <p className="mt-2 text-[11px] opacity-70">
                                  {new Date(message.created_at).toLocaleString()}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex h-full items-center justify-center text-center text-sm text-gray-500 dark:text-gray-400">
                          Start a new medical chat to discuss symptoms, medicine safety questions, or care concerns.
                        </div>
                      )}
                    </div>

                    {chatState.error ? (
                      <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                        {chatState.error}
                      </div>
                    ) : null}

                    {chatState.success ? (
                      <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                        {chatState.success}
                      </div>
                    ) : null}

                    <div className="mt-4">
                      <textarea
                        value={chatInput}
                        onChange={(event) =>
                          setChatInput(
                            event.target.value.slice(0, MAX_CHAT_MESSAGE_LENGTH)
                          )
                        }
                        rows={4}
                        placeholder="Describe your symptom or ask a medical safety question. Example: I have had fever and sore throat for two days."
                        className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-4 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                      />
                      <div className="mt-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                        <span>
                          Medical topics only. No medicine recommendations or dosage advice.
                        </span>
                        <span>{chatInput.length} / {MAX_CHAT_MESSAGE_LENGTH}</span>
                      </div>
                    </div>

                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={handleSendChatMessage}
                        disabled={chatState.isSending}
                        className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Send className="h-4 w-4" />
                        {chatState.isSending ? "Sending..." : "Send to Medical Chat"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {activeSection === "intake" ? (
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
            ) : null}

            {activeSection === "timeline" ? (
              <div className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
                <div className="flex items-start gap-4">
                  <div className="rounded-2xl bg-violet-50 p-3 text-violet-500 dark:bg-violet-950/30">
                    <CalendarClock className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-foreground">
                      Symptom Timeline
                    </h2>
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                      Each processed symptom entry from voice, text, or medical chat is added here in reverse chronological order and kept in IndexedDB for this browser.
                    </p>
                  </div>
                </div>

                <div className="mt-6 space-y-3">
                  {history.length ? (
                    history.slice(0, 8).map((record) => (
                      <button
                        key={record.id}
                        type="button"
                        onClick={() => setSelectedResult(record)}
                        className="w-full rounded-2xl border border-gray-100 bg-slate-50 p-4 text-left transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <p className="text-sm font-semibold text-foreground">
                              {record.structured_summary.symptoms.join(", ")}
                            </p>
                            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-500 dark:bg-slate-800 dark:text-gray-300">
                              {record.input_mode}
                            </span>
                          </div>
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
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
}
