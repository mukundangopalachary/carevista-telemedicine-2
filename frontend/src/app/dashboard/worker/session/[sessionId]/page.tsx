"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Clock3,
  FileHeart,
  Loader2,
  MessageSquareText,
  Mic,
  ShieldCheck,
  Stethoscope,
  Video,
  Wallet,
} from "lucide-react";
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
  type AssistedSessionDetail,
  type ChatResponse,
  type CrowdfundingResource,
  type DoctorDirectoryEntry,
  type SymptomResponse,
} from "@/lib/assistedAccess";

export default function WorkerSessionPage() {
  const router = useRouter();
  const params = useParams<{ sessionId: string }>();
  const sessionId = typeof params.sessionId === "string" ? params.sessionId : "";
  const [worker, setWorker] = useState<WorkerSession | null>(null);
  const [sessionDetail, setSessionDetail] = useState<AssistedSessionDetail | null>(null);
  const [doctors, setDoctors] = useState<DoctorDirectoryEntry[]>([]);
  const [resources, setResources] = useState<CrowdfundingResource[]>([]);
  const [selectedDoctorReg, setSelectedDoctorReg] = useState("");
  const [latestChatReply, setLatestChatReply] = useState<ChatResponse | null>(null);
  const [latestSymptomLog, setLatestSymptomLog] = useState<SymptomResponse | null>(null);
  const [extendForm, setExtendForm] = useState({
    consentMode: "voice" as "voice" | "text",
    consentLanguage: "en",
    consentStatement: "",
    otpRequestId: "",
    otp: "",
  });
  const [symptomForm, setSymptomForm] = useState({
    language: "en",
    inputMode: "voice",
    rawTranscript: "",
  });
  const [chatForm, setChatForm] = useState({
    language: "en",
    message: "",
  });
  const [pageState, setPageState] = useState({
    error: null as string | null,
    success: null as string | null,
    isLoadingDetail: true,
    isSendingExtendOtp: false,
    isExtending: false,
    isRevoking: false,
    isLoggingSymptom: false,
    isUsingChat: false,
    isSubmittingConsultation: false,
  });

  useEffect(() => {
    const currentWorker = getWorkerSession();
    if (!currentWorker) {
      router.push("/auth/institution");
      return;
    }
    setWorker(currentWorker);
  }, [router]);

  useEffect(() => {
    if (!worker || !sessionId) {
      return;
    }

    let isActive = true;
    const loadDetail = async () => {
      setPageState((current) => ({
        ...current,
        error: null,
        isLoadingDetail: true,
      }));

      try {
        const [detailResponse, resourcesResponse, doctorsResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}`, {
            headers: {
              "X-Worker-Account-Id": worker.id,
            },
          }),
          fetch(
            `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/crowdfunding`,
            {
              headers: {
                "X-Worker-Account-Id": worker.id,
              },
            }
          ),
          fetch(`${API_BASE_URL}/api/doctors`),
        ]);

        const detailData = (await detailResponse.json()) as
          | AssistedSessionDetail
          | { detail?: string };
        const resourcesData = (await resourcesResponse.json()) as
          | { resources: CrowdfundingResource[]; detail?: string }
          | { detail?: string };
        const doctorsData = (await doctorsResponse.json()) as
          | { doctors: DoctorDirectoryEntry[]; detail?: string }
          | { detail?: string };

        if (!detailResponse.ok) {
          const message =
            "detail" in detailData && detailData.detail
              ? detailData.detail
              : "Session detail could not be loaded.";
          throw new Error(message);
        }
        if (!resourcesResponse.ok) {
          throw new Error(
            "detail" in resourcesData && resourcesData.detail
              ? resourcesData.detail
              : "Funding resources could not be loaded."
          );
        }
        if (!doctorsResponse.ok) {
          throw new Error(
            "detail" in doctorsData && doctorsData.detail
              ? doctorsData.detail
              : "Doctors could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const nextDetail = detailData as AssistedSessionDetail;
        setSessionDetail(nextDetail);
        setDoctors((doctorsData as { doctors: DoctorDirectoryEntry[] }).doctors);
        setResources((resourcesData as { resources: CrowdfundingResource[] }).resources);
        setSelectedDoctorReg(
          nextDetail.latest_consultations[0]?.doctor_registration_number || ""
        );
        setPageState((current) => ({
          ...current,
          isLoadingDetail: false,
        }));
      } catch (error) {
        if (!isActive) {
          return;
        }
        const message =
          error instanceof Error ? error.message : "Session detail could not be loaded.";
        if (
          message.includes("not active") ||
          message.includes("denied") ||
          message.includes("not found")
        ) {
          router.push("/dashboard/worker");
          return;
        }
        setPageState((current) => ({
          ...current,
          error: message,
          isLoadingDetail: false,
        }));
      }
    };

    void loadDetail();
    const intervalId = window.setInterval(() => {
      void loadDetail();
    }, 30000);

    return () => {
      isActive = false;
      window.clearInterval(intervalId);
    };
  }, [router, sessionId, worker]);

  const refreshCurrentSession = async () => {
    if (!worker || !sessionId) {
      return;
    }
    const response = await fetch(`${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}`, {
      headers: {
        "X-Worker-Account-Id": worker.id,
      },
    });
    const data = (await response.json()) as AssistedSessionDetail | { detail?: string };
    if (!response.ok) {
      throw new Error(
        "detail" in data && data.detail ? data.detail : "Session refresh failed."
      );
    }
    setSessionDetail(data as AssistedSessionDetail);
  };

  const requestExtensionOtp = async () => {
    if (!worker || !sessionDetail) {
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isSendingExtendOtp: true,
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
            patient_identifier: sessionDetail.patient_uid,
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
            : "Extension OTP could not be created."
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
        throw new Error(mailData.detail || "Extension OTP email could not be sent.");
      }

      setExtendForm((current) => ({
        ...current,
        otpRequestId: generatedOtp.otp_request_id,
        otp: "",
      }));
      setPageState((current) => ({
        ...current,
        isSendingExtendOtp: false,
        success: `Fresh OTP sent to ${generatedOtp.patient_email}.`,
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? error.message
            : "Extension OTP email could not be sent.",
        isSendingExtendOtp: false,
      }));
    }
  };

  const extendSession = async () => {
    if (!worker || !sessionId) {
      return;
    }
    if (!extendForm.otpRequestId) {
      setPageState((current) => ({
        ...current,
        error: "Send a fresh OTP before extending assisted access.",
      }));
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isExtending: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/extend`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            consent_mode: extendForm.consentMode,
            consent_language: extendForm.consentLanguage.trim(),
            consent_statement: extendForm.consentStatement.trim(),
            otp_request_id: extendForm.otpRequestId,
            otp: extendForm.otp.trim(),
          }),
        }
      );
      const data = (await response.json()) as { detail?: string };
      if (!response.ok) {
        throw new Error(data.detail || "Session could not be extended.");
      }
      setExtendForm((current) => ({
        ...current,
        consentStatement: "",
        otpRequestId: "",
        otp: "",
      }));
      await refreshCurrentSession();
      setPageState((current) => ({
        ...current,
        isExtending: false,
        success: "Assisted access extended with fresh OTP consent.",
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Session could not be extended.",
        isExtending: false,
      }));
    }
  };

  const revokeSession = async () => {
    if (!worker || !sessionId) {
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isRevoking: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/revoke`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            reason: "Patient requested end of assisted access.",
          }),
        }
      );
      const data = (await response.json()) as { detail?: string };
      if (!response.ok) {
        throw new Error(data.detail || "Session could not be revoked.");
      }
      router.push("/dashboard/worker");
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Session could not be revoked.",
        isRevoking: false,
      }));
    }
  };

  const logSymptoms = async () => {
    if (!worker || !sessionId) {
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isLoggingSymptom: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/symptoms`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            language: symptomForm.language,
            input_mode: symptomForm.inputMode,
            raw_transcript: symptomForm.rawTranscript,
          }),
        }
      );
      const data = (await response.json()) as SymptomResponse | { detail?: string };
      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail ? data.detail : "Symptoms could not be logged."
        );
      }
      setLatestSymptomLog(data as SymptomResponse);
      setSymptomForm((current) => ({ ...current, rawTranscript: "" }));
      await refreshCurrentSession();
      setPageState((current) => ({
        ...current,
        isLoggingSymptom: false,
        success: "Patient symptoms logged under assisted access.",
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Symptoms could not be logged.",
        isLoggingSymptom: false,
      }));
    }
  };

  const useChat = async () => {
    if (!worker || !sessionId) {
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isUsingChat: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            language: chatForm.language,
            message: chatForm.message,
          }),
        }
      );
      const data = (await response.json()) as ChatResponse | { detail?: string };
      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail ? data.detail : "Chat could not be used."
        );
      }
      setLatestChatReply(data as ChatResponse);
      setChatForm((current) => ({ ...current, message: "" }));
      if ((data as ChatResponse).extracted_symptom_entry) {
        setLatestSymptomLog((data as ChatResponse).extracted_symptom_entry);
      }
      await refreshCurrentSession();
      setPageState((current) => ({
        ...current,
        isUsingChat: false,
        success: "Medical intake chatbot used for the current patient.",
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Chat could not be used.",
        isUsingChat: false,
      }));
    }
  };

  const requestConsultation = async () => {
    if (!worker || !sessionId || !selectedDoctorReg) {
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      success: null,
      isSubmittingConsultation: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/consultations`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Account-Id": worker.id,
          },
          body: JSON.stringify({
            doctor_registration_number: selectedDoctorReg,
          }),
        }
      );
      const data = (await response.json()) as { detail?: string };
      if (!response.ok) {
        throw new Error(data.detail || "Consultation request could not be created.");
      }
      await refreshCurrentSession();
      setPageState((current) => ({
        ...current,
        isSubmittingConsultation: false,
        success: "Consultation request created under the active patient session.",
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? error.message
            : "Consultation request could not be created.",
        isSubmittingConsultation: false,
      }));
    }
  };

  const downloadPrescription = async (consultationId: string) => {
    if (!worker || !sessionId) {
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/worker/assisted-access/sessions/${sessionId}/consultations/${consultationId}/prescription`,
        {
          headers: {
            "X-Worker-Account-Id": worker.id,
          },
        }
      );
      if (!response.ok) {
        const data = (await response.json()) as { detail?: string };
        throw new Error(data.detail || "Prescription could not be downloaded.");
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `prescription-${consultationId}.pdf`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? error.message
            : "Prescription could not be downloaded.",
      }));
    }
  };

  const handleLogout = () => {
    clearWorkerSession();
    router.push("/auth/institution");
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => router.push("/dashboard/worker")}
            className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-2xl bg-red-50 px-5 py-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
          >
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

        {pageState.isLoadingDetail ? (
          <div className="mt-8 flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-sm text-gray-500 dark:border-gray-700 dark:bg-slate-800 dark:text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading patient assistance workspace...
          </div>
        ) : null}

        {sessionDetail && !pageState.isLoadingDetail ? (
          <div className="mt-8 space-y-6">
            <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
                    Assisted Session
                  </p>
                  <h1 className="mt-2 text-4xl font-extrabold text-foreground">
                    {sessionDetail.patient_name}
                  </h1>
                  <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
                    {sessionDetail.patient_email}
                  </p>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Consent: {sessionDetail.consent_mode} in {sessionDetail.consent_language}
                  </p>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Expires in {formatRemaining(sessionDetail.remaining_seconds)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void requestExtensionOtp()}
                    disabled={pageState.isSendingExtendOtp || sessionDetail.status !== "active"}
                    className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
                  >
                    {pageState.isSendingExtendOtp ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Clock3 className="h-4 w-4" />
                    )}
                    Send Fresh OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => void extendSession()}
                    disabled={pageState.isExtending || sessionDetail.status !== "active"}
                    className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                  >
                    {pageState.isExtending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    Extend Session
                  </button>
                  <button
                    type="button"
                    onClick={() => void revokeSession()}
                    disabled={pageState.isRevoking || sessionDetail.status !== "active"}
                    className="inline-flex items-center gap-2 rounded-2xl bg-red-50 px-5 py-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
                  >
                    {pageState.isRevoking ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    End Session
                  </button>
                </div>
              </div>

              <div className="mt-6 grid gap-3">
                <textarea
                  value={extendForm.consentStatement}
                  onChange={(event) =>
                    setExtendForm((current) => ({
                      ...current,
                      consentStatement: event.target.value,
                    }))
                  }
                  placeholder="Record fresh patient consent for extension"
                  className="min-h-24 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                />
                <div className="grid gap-3 md:grid-cols-3">
                  <select
                    value={extendForm.consentMode}
                    onChange={(event) =>
                      setExtendForm((current) => ({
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
                    value={extendForm.consentLanguage}
                    onChange={(event) =>
                      setExtendForm((current) => ({
                        ...current,
                        consentLanguage: event.target.value,
                      }))
                    }
                    placeholder="Consent language"
                    className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                  />
                  <input
                    value={extendForm.otp}
                    onChange={(event) =>
                      setExtendForm((current) => ({
                        ...current,
                        otp: event.target.value,
                      }))
                    }
                    placeholder="Fresh OTP told by patient"
                    className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                  />
                </div>
              </div>
            </section>

            <div className="grid gap-6 xl:grid-cols-2">
              <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Mic className="h-4 w-4 text-primary" />
                  Symptom Logging
                </div>
                <div className="mt-4 grid gap-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    <input
                      value={symptomForm.language}
                      onChange={(event) =>
                        setSymptomForm((current) => ({
                          ...current,
                          language: event.target.value,
                        }))
                      }
                      placeholder="Input language"
                      className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                    />
                    <select
                      value={symptomForm.inputMode}
                      onChange={(event) =>
                        setSymptomForm((current) => ({
                          ...current,
                          inputMode: event.target.value,
                        }))
                      }
                      className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                    >
                      <option value="voice">Voice assisted</option>
                      <option value="text">Text assisted</option>
                    </select>
                  </div>
                  <textarea
                    value={symptomForm.rawTranscript}
                    onChange={(event) =>
                      setSymptomForm((current) => ({
                        ...current,
                        rawTranscript: event.target.value,
                      }))
                    }
                    placeholder="Record the patient's symptoms in their own words"
                    className="min-h-28 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void logSymptoms()}
                    disabled={pageState.isLoggingSymptom}
                    className="inline-flex items-center gap-2 self-start rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                  >
                    {pageState.isLoggingSymptom ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    Log Symptoms
                  </button>
                </div>
                {latestSymptomLog ? (
                  <div className="mt-4 rounded-2xl border border-gray-100 bg-slate-50 p-4 text-sm dark:border-gray-700 dark:bg-slate-900">
                    <p className="font-semibold text-foreground">
                      Latest log triage: {latestSymptomLog.triage.level}
                    </p>
                    <p className="mt-2 text-gray-600 dark:text-gray-300">
                      Symptoms: {latestSymptomLog.structured_summary.symptoms.join(", ")}
                    </p>
                  </div>
                ) : null}
              </section>

              <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <MessageSquareText className="h-4 w-4 text-primary" />
                  Multilingual Intake Chat
                </div>
                <div className="mt-4 grid gap-3">
                  <input
                    value={chatForm.language}
                    onChange={(event) =>
                      setChatForm((current) => ({
                        ...current,
                        language: event.target.value,
                      }))
                    }
                    placeholder="Conversation language"
                    className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                  />
                  <textarea
                    value={chatForm.message}
                    onChange={(event) =>
                      setChatForm((current) => ({
                        ...current,
                        message: event.target.value,
                      }))
                    }
                    placeholder="Ask a medically relevant, non-leading question or capture the patient's answer"
                    className="min-h-28 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => void useChat()}
                    disabled={pageState.isUsingChat}
                    className="inline-flex items-center gap-2 self-start rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                  >
                    {pageState.isUsingChat ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    Use Chatbot
                  </button>
                </div>
                {latestChatReply ? (
                  <div className="mt-4 rounded-2xl border border-gray-100 bg-slate-50 p-4 text-sm dark:border-gray-700 dark:bg-slate-900">
                    <p className="font-semibold text-foreground">Chatbot reply</p>
                    <p className="mt-2 text-gray-600 dark:text-gray-300">
                      {latestChatReply.reply.content}
                    </p>
                  </div>
                ) : null}
              </section>
            </div>

            <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Stethoscope className="h-4 w-4 text-primary" />
                Doctor Selection
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
                <select
                  value={selectedDoctorReg}
                  onChange={(event) => setSelectedDoctorReg(event.target.value)}
                  className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-900"
                >
                  <option value="">Choose doctor</option>
                  {doctors.map((doctorItem) => (
                    <option
                      key={doctorItem.registration_number}
                      value={doctorItem.registration_number}
                    >
                      Dr. {doctorItem.name} · {doctorItem.specialty || "General"}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void requestConsultation()}
                  disabled={!selectedDoctorReg || pageState.isSubmittingConsultation}
                  className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                >
                  {pageState.isSubmittingConsultation ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Request Doctor
                </button>
              </div>
            </section>

            <div className="grid gap-6 xl:grid-cols-2">
              <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <FileHeart className="h-4 w-4 text-primary" />
                  Consultations
                </div>
                <div className="mt-4 space-y-3">
                  {sessionDetail.latest_consultations.length ? (
                    sessionDetail.latest_consultations.map((consultation) => (
                      <div
                        key={consultation.consultation_request_id}
                        className="rounded-2xl border border-gray-100 bg-slate-50 p-4 dark:border-gray-700 dark:bg-slate-900"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-semibold text-foreground">
                            Dr. {consultation.doctor_name}
                          </p>
                          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-600 dark:bg-slate-800 dark:text-gray-200">
                            {consultation.status.toUpperCase()}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                          {new Date(consultation.created_at).toLocaleString()}
                        </p>
                        {consultation.call_room_url ? (
                          <a
                            href={consultation.call_room_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-700"
                          >
                            <Video className="h-3.5 w-3.5" />
                            Join Call
                          </a>
                        ) : null}
                        {consultation.prescription_available ? (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadPrescription(consultation.consultation_request_id)
                            }
                            className="mt-3 ml-3 inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700"
                          >
                            Download Prescription
                          </button>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <div className="rounded-2xl border border-dashed border-gray-200 p-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                      No consultations yet in this session.
                    </div>
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Wallet className="h-4 w-4 text-primary" />
                  Financial Assistance
                </div>
                <div className="mt-4 space-y-3">
                  {resources.map((resource) => (
                    <a
                      key={resource.id}
                      href={resource.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-2xl border border-gray-100 bg-slate-50 p-4 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:hover:bg-slate-700"
                    >
                      <p className="text-sm font-semibold text-foreground">
                        {resource.title}
                      </p>
                      <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                        {resource.description}
                      </p>
                    </a>
                  ))}
                </div>
              </section>
            </div>

            <section className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Audit Trail
              </div>
              <div className="mt-4 space-y-3">
                {sessionDetail.recent_audit.map((auditItem) => (
                  <div
                    key={auditItem.id}
                    className="rounded-2xl border border-gray-100 bg-slate-50 p-4 dark:border-gray-700 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-foreground">
                        {auditItem.action.replaceAll("_", " ")}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {new Date(auditItem.timestamp).toLocaleString()}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      Actor: {auditItem.actor_role} · {auditItem.actor_id}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
