"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Filter,
  Loader2,
  Mail,
  MessageSquareText,
  TriangleAlert,
  UserRound,
  Video,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getDoctorSession, type DoctorSession } from "@/lib/doctorSession";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type ConsultationRequestItem = {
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
  highest_triage: "LOW" | "MEDIUM" | "HIGH";
  latest_log_at: string | null;
  summary_text: string;
  summary_source: "huggingface" | "fallback";
  summary_model: string | null;
};

type ConsultationRequestDetail = {
  consultation_request_id: string;
  patient_uid: string;
  patient_name: string;
  patient_email: string;
  patient_age: number | null;
  patient_photo_url: string | null;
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
  highest_triage: "LOW" | "MEDIUM" | "HIGH";
  latest_log_at: string | null;
  timeframe_days: number;
  summary_text: string;
  summary_source: "huggingface" | "fallback";
  summary_model: string | null;
  triage_metrics: {
    high_count: number;
    medium_count: number;
    low_count: number;
    total_entries: number;
    symptom_frequency: Record<string, number>;
  };
  recent_entries: Array<{
    id: string;
    input_mode: string;
    raw_transcript: string;
    created_at: string;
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
  }>;
};

type ConsultationMessage = {
  id: string;
  sender_role: "patient" | "doctor";
  sender_id: string;
  sender_name: string;
  content: string;
  created_at: string;
};

type ReviewState = {
  detailError: string | null;
  isLoadingDetail: boolean;
  isAccepting: boolean;
  hasReviewed: boolean;
  mailStatus: string | null;
  chatError: string | null;
  chatStatus: string | null;
  isLoadingMessages: boolean;
  isSendingMessage: boolean;
};

function getTriageBadgeClass(level: "LOW" | "MEDIUM" | "HIGH") {
  if (level === "HIGH") {
    return "bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300";
  }

  if (level === "MEDIUM") {
    return "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-300";
  }

  return "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-300";
}

export default function DoctorRequestsPage() {
  const router = useRouter();
  const [doctor, setDoctor] = useState<DoctorSession | null>(null);
  const [timeFilter, setTimeFilter] = useState("7d");
  const [triageFilter, setTriageFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [requests, setRequests] = useState<ConsultationRequestItem[]>([]);
  const [selectedRequest, setSelectedRequest] =
    useState<ConsultationRequestItem | null>(null);
  const [requestDetail, setRequestDetail] =
    useState<ConsultationRequestDetail | null>(null);
  const [messages, setMessages] = useState<ConsultationMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [prescriptionForm, setPrescriptionForm] = useState({
    diagnosis: "",
    medications: "",
    instructions: "",
    signature_name: "",
  });
  const [listState, setListState] = useState<{
    error: string | null;
    isLoadingList: boolean;
  }>({
    error: null,
    isLoadingList: true,
  });
  const [reviewState, setReviewState] = useState<ReviewState>({
    detailError: null,
    isLoadingDetail: false,
    isAccepting: false,
    hasReviewed: false,
    mailStatus: null,
    chatError: null,
    chatStatus: null,
    isLoadingMessages: false,
    isSendingMessage: false,
  });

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

    const loadRequests = async () => {
      setListState({
        error: null,
        isLoadingList: true,
      });

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/doctor/consultation-requests?time_filter=${timeFilter}&triage=${triageFilter}&status=${statusFilter}`,
          {
            headers: {
              "X-Doctor-Registration-Number": doctor.registration_number,
            },
          }
        );
        const data = (await response.json()) as
          | { requests: ConsultationRequestItem[]; detail?: string }
          | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Consultation requests could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const nextRequests = (data as { requests: ConsultationRequestItem[] }).requests;
        setRequests(nextRequests);
        setSelectedRequest((current) => {
          if (!current) {
            return nextRequests[0] || null;
          }

          return (
            nextRequests.find(
              (request) =>
                request.consultation_request_id === current.consultation_request_id
            ) ||
            nextRequests[0] ||
            null
          );
        });
        setListState({
          error: null,
          isLoadingList: false,
        });
      } catch (error) {
        if (!isActive) {
          return;
        }

        setListState({
          error:
            error instanceof Error
              ? error.message
              : "Consultation requests could not be loaded.",
          isLoadingList: false,
        });
      }
    };

    void loadRequests();

    return () => {
      isActive = false;
    };
  }, [doctor, timeFilter, triageFilter, statusFilter]);

  useEffect(() => {
    setRequestDetail(null);
    setMessages([]);
    setChatInput("");
    setPrescriptionForm({
      diagnosis: "",
      medications: "",
      instructions: "",
      signature_name: doctor?.name || "",
    });
    setReviewState({
      detailError: null,
      isLoadingDetail: false,
      isAccepting: false,
      hasReviewed: false,
      mailStatus: null,
      chatError: null,
      chatStatus: null,
      isLoadingMessages: false,
      isSendingMessage: false,
    });
  }, [doctor?.name, selectedRequest?.consultation_request_id]);

  const loadRequestDetail = async () => {
    if (!doctor || !selectedRequest) {
      return;
    }

    setReviewState((current) => ({
      ...current,
      detailError: null,
      isLoadingDetail: true,
      hasReviewed: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/doctor/consultation-requests/${selectedRequest.patient_uid}/${selectedRequest.consultation_request_id}`,
        {
          headers: {
            "X-Doctor-Registration-Number": doctor.registration_number,
          },
        }
      );
      const data = (await response.json()) as
        | ConsultationRequestDetail
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Consultation request detail could not be loaded."
        );
      }

      setRequestDetail(data as ConsultationRequestDetail);
      setSelectedRequest((current) =>
        current
          ? {
              ...current,
              status: (data as ConsultationRequestDetail).status,
              updated_at: (data as ConsultationRequestDetail).updated_at,
              chat_enabled: (data as ConsultationRequestDetail).chat_enabled,
              call_room_id: (data as ConsultationRequestDetail).call_room_id,
              call_room_url: (data as ConsultationRequestDetail).call_room_url,
              prescription_available: (data as ConsultationRequestDetail)
                .prescription_available,
              prescription_created_at: (data as ConsultationRequestDetail)
                .prescription_created_at,
            }
          : current
      );
      setReviewState((current) => ({
        ...current,
        detailError: null,
        isLoadingDetail: false,
      }));
    } catch (error) {
      setReviewState((current) => ({
        ...current,
        detailError:
          error instanceof Error
            ? error.message
            : "Consultation request detail could not be loaded.",
        isLoadingDetail: false,
      }));
    }
  };

  useEffect(() => {
    if (
      !doctor ||
      !selectedRequest ||
      !["accepted", "completed"].includes(selectedRequest.status)
    ) {
      setMessages([]);
      return;
    }

    let isActive = true;

    const loadMessages = async () => {
      setReviewState((current) => ({
        ...current,
        chatError: null,
        isLoadingMessages: true,
      }));

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/doctor/consultations/${selectedRequest.consultation_request_id}/messages`,
          {
            headers: {
              "X-Doctor-Registration-Number": doctor.registration_number,
            },
          }
        );
        const data = (await response.json()) as
          | {
              status: string;
              call_room_id: string | null;
              call_room_url: string | null;
              messages: ConsultationMessage[];
              detail?: string;
            }
          | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Consultation chat could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const nextData = data as {
          status: string;
          call_room_id: string | null;
          call_room_url: string | null;
          messages: ConsultationMessage[];
        };
        setMessages(nextData.messages);
        setSelectedRequest((current) =>
          current
            ? {
                ...current,
                status: nextData.status,
                chat_enabled: ["accepted", "completed"].includes(nextData.status),
                call_room_id: nextData.call_room_id,
                call_room_url: nextData.call_room_url,
              }
            : current
        );
        setRequestDetail((current) =>
          current
            ? {
                ...current,
                status: nextData.status,
                chat_enabled: ["accepted", "completed"].includes(nextData.status),
                call_room_id: nextData.call_room_id,
                call_room_url: nextData.call_room_url,
              }
            : current
        );
        setReviewState((current) => ({
          ...current,
          isLoadingMessages: false,
        }));
      } catch (error) {
        if (!isActive) {
          return;
        }

        setReviewState((current) => ({
          ...current,
          chatError:
            error instanceof Error
              ? error.message
              : "Consultation chat could not be loaded.",
          isLoadingMessages: false,
        }));
      }
    };

    void loadMessages();
    const intervalId = window.setInterval(() => {
      void loadMessages();
    }, 8000);

    return () => {
      isActive = false;
      window.clearInterval(intervalId);
    };
  }, [doctor, selectedRequest?.consultation_request_id, selectedRequest?.status]);

  const acceptSelectedRequest = async () => {
    if (!doctor || !selectedRequest) {
      return;
    }

    if (!reviewState.hasReviewed) {
      await loadRequestDetail();
    }

    setReviewState((current) => ({
      ...current,
      detailError: null,
      isAccepting: true,
      mailStatus: null,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/doctor/consultation-requests/${selectedRequest.patient_uid}/${selectedRequest.consultation_request_id}/accept`,
        {
          method: "POST",
          headers: {
            "X-Doctor-Registration-Number": doctor.registration_number,
          },
        }
      );
      const data = (await response.json()) as
        | { id: string; status: string; updated_at: string; detail?: string }
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Consultation request could not be accepted."
        );
      }

      const nextStatus = (data as { status: string }).status;
      const updatedAt = (data as { updated_at: string }).updated_at;

      setRequests((current) =>
        current.map((request) =>
          request.consultation_request_id ===
          selectedRequest.consultation_request_id
            ? {
                ...request,
                status: nextStatus,
                updated_at: updatedAt,
                chat_enabled: true,
                call_room_id:
                  request.call_room_id ||
                  `carevista-${request.consultation_request_id.slice(0, 16).toLowerCase()}`,
                call_room_url:
                  request.call_room_url ||
                  `https://meet.jit.si/carevista-${request.consultation_request_id
                    .slice(0, 16)
                    .toLowerCase()}`,
              }
            : request
        )
      );
      setSelectedRequest((current) =>
        current
          ? {
              ...current,
              status: nextStatus,
              updated_at: updatedAt,
              chat_enabled: true,
              call_room_id:
                current.call_room_id ||
                `carevista-${current.consultation_request_id.slice(0, 16).toLowerCase()}`,
              call_room_url:
                current.call_room_url ||
                `https://meet.jit.si/carevista-${current.consultation_request_id
                  .slice(0, 16)
                  .toLowerCase()}`,
            }
          : current
      );
      await loadRequestDetail();

      const mailResponse = await fetch("/api/consultation-approved", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          patientEmail: selectedRequest.patient_email,
          patientName: selectedRequest.patient_name,
          doctorName: doctor.name,
        }),
      });
      const mailData = (await mailResponse.json()) as
        | { ok?: boolean; detail?: string }
        | { detail?: string };

      setReviewState((current) => ({
        ...current,
        isAccepting: false,
        mailStatus: mailResponse.ok
          ? `Approval email sent to ${selectedRequest.patient_email}.`
          : `Consultation accepted, but email was not sent: ${
              "detail" in mailData && mailData.detail
                ? mailData.detail
                : "unknown mail error"
            }`,
      }));
    } catch (error) {
      setReviewState((current) => ({
        ...current,
        detailError:
          error instanceof Error
            ? error.message
            : "Consultation request could not be accepted.",
        isAccepting: false,
      }));
    }
  };

  const sendMessage = async () => {
    if (!doctor || !selectedRequest || !chatInput.trim()) {
      return;
    }

    setReviewState((current) => ({
      ...current,
      chatError: null,
      chatStatus: null,
      isSendingMessage: true,
    }));

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/doctor/consultations/${selectedRequest.consultation_request_id}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Doctor-Registration-Number": doctor.registration_number,
          },
          body: JSON.stringify({
            content: chatInput.trim(),
          }),
        }
      );
      const data = (await response.json()) as ConsultationMessage | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Message could not be sent."
        );
      }

      setMessages((current) => [...current, data as ConsultationMessage]);
      setChatInput("");
      setReviewState((current) => ({
        ...current,
        isSendingMessage: false,
        chatStatus: "Message sent.",
      }));
    } catch (error) {
      setReviewState((current) => ({
        ...current,
        chatError:
          error instanceof Error ? error.message : "Message could not be sent.",
        isSendingMessage: false,
      }));
    }
  };

  const completeSelectedRequest = async () => {
    if (!doctor || !selectedRequest) {
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/doctor/consultation-requests/${selectedRequest.patient_uid}/${selectedRequest.consultation_request_id}/complete`,
        {
          method: "POST",
          headers: {
            "X-Doctor-Registration-Number": doctor.registration_number,
          },
        }
      );
      const data = (await response.json()) as
        | { status: string; updated_at: string; detail?: string }
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Consultation could not be completed."
        );
      }

      const nextStatus = (data as { status: string }).status;
      const updatedAt = (data as { updated_at: string }).updated_at;
      setRequests((current) =>
        current.map((request) =>
          request.consultation_request_id ===
          selectedRequest.consultation_request_id
            ? { ...request, status: nextStatus, updated_at: updatedAt }
            : request
        )
      );
      setSelectedRequest((current) =>
        current ? { ...current, status: nextStatus, updated_at: updatedAt } : current
      );
      setRequestDetail((current) =>
        current ? { ...current, status: nextStatus, updated_at: updatedAt } : current
      );
      setReviewState((current) => ({
        ...current,
        chatStatus: "Consultation marked as completed.",
      }));
    } catch (error) {
      setReviewState((current) => ({
        ...current,
        chatError:
          error instanceof Error
            ? error.message
            : "Consultation could not be completed.",
      }));
    }
  };

  const createPrescription = async () => {
    if (!doctor || !selectedRequest) {
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/doctor/consultations/${selectedRequest.consultation_request_id}/prescription`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Doctor-Registration-Number": doctor.registration_number,
          },
          body: JSON.stringify(prescriptionForm),
        }
      );
      const data = (await response.json()) as
        | { created_at?: string; detail?: string }
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Prescription could not be created."
        );
      }

      const createdAt =
        "created_at" in data && typeof data.created_at === "string"
          ? data.created_at
          : new Date().toISOString();
      setSelectedRequest((current) =>
        current
          ? {
              ...current,
              prescription_available: true,
              prescription_created_at: createdAt,
            }
          : current
      );
      setRequestDetail((current) =>
        current
          ? {
              ...current,
              prescription_available: true,
              prescription_created_at: createdAt,
            }
          : current
      );
      setReviewState((current) => ({
        ...current,
        chatStatus: "Prescription PDF generated.",
      }));
    } catch (error) {
      setReviewState((current) => ({
        ...current,
        chatError:
          error instanceof Error
            ? error.message
            : "Prescription could not be created.",
      }));
    }
  };

  const downloadPrescription = async () => {
    if (!doctor || !selectedRequest) {
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/doctor/consultations/${selectedRequest.consultation_request_id}/prescription`,
        {
          headers: {
            "X-Doctor-Registration-Number": doctor.registration_number,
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
      link.download = `prescription-${selectedRequest.consultation_request_id}.pdf`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setReviewState((current) => ({
        ...current,
        chatError:
          error instanceof Error
            ? error.message
            : "Prescription could not be downloaded.",
      }));
    }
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
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
              Consultation Requests
            </p>
            <h1 className="mt-2 text-4xl font-extrabold text-foreground">
              Patient request queue
            </h1>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
              Review pending patients, accept them, and continue the case through chat and video call.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/dashboard/doctor"
              className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </Link>
            <Link
              href="/dashboard/doctor/profile"
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
            >
              Doctor Profile
            </Link>
          </div>
        </div>

        <div className="mb-8 flex flex-wrap gap-4 rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Filter className="h-4 w-4 text-primary" />
            Filters
          </div>
          <select
            value={timeFilter}
            onChange={(event) => setTimeFilter(event.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
          >
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="all">All requests</option>
          </select>
          <select
            value={triageFilter}
            onChange={(event) => setTriageFilter(event.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
          >
            <option value="all">All triage levels</option>
            <option value="high">High only</option>
            <option value="medium">Medium only</option>
            <option value="low">Low only</option>
          </select>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending only</option>
            <option value="accepted">Accepted only</option>
            <option value="completed">Completed only</option>
          </select>
        </div>

        <div className="grid gap-8 xl:grid-cols-[0.9fr_1.1fr]">
          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <h2 className="text-2xl font-bold text-foreground">
              Request List
            </h2>

            {listState.isLoadingList ? (
              <div className="mt-6 flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading consultation requests...
              </div>
            ) : null}

            {!listState.isLoadingList && listState.error ? (
              <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                {listState.error}
              </div>
            ) : null}

            {!listState.isLoadingList && !listState.error && !requests.length ? (
              <div className="mt-6 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                No consultation requests match the current filters.
              </div>
            ) : null}

            {!listState.isLoadingList && requests.length ? (
              <div className="mt-6 space-y-3">
                {requests.map((request) => (
                  <button
                    key={request.consultation_request_id}
                    type="button"
                    onClick={() => setSelectedRequest(request)}
                    className={`w-full rounded-2xl border p-5 text-left transition-colors ${
                      selectedRequest?.consultation_request_id ===
                      request.consultation_request_id
                        ? "border-primary bg-teal-50 dark:bg-teal-950/30"
                        : "border-gray-100 bg-slate-50 hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-lg font-bold text-foreground">
                        {request.patient_name}
                      </h3>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${getTriageBadgeClass(
                          request.highest_triage
                        )}`}
                      >
                        {request.highest_triage}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                      Requested {new Date(request.created_at).toLocaleString()}
                    </p>
                    <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                      {request.patient_email}
                    </p>
                    <p className="mt-2 text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Status: {request.status}
                    </p>
                  </button>
                ))}
              </div>
            ) : null}
          </section>

          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            {reviewState.isLoadingDetail ? (
              <div className="flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading patient request detail...
              </div>
            ) : null}

            {!reviewState.isLoadingDetail && selectedRequest ? (
              <div className="space-y-6">
                <div className="flex flex-col gap-5 rounded-2xl border border-gray-100 bg-slate-50 p-6 dark:border-gray-700 dark:bg-slate-900/60 md:flex-row md:items-start md:justify-between">
                  <div className="flex items-center gap-4">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-primary dark:bg-slate-700">
                      <UserRound className="h-8 w-8" />
                    </div>
                    <div>
                      <h2 className="text-3xl font-extrabold text-foreground">
                        {selectedRequest.patient_name}
                      </h2>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Age: {selectedRequest.patient_age ?? "Not provided"}
                      </p>
                      <div className="mt-2 flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                        <Mail className="h-4 w-4" />
                        {selectedRequest.patient_email}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <span
                      className={`rounded-full px-4 py-2 text-sm font-semibold ${getTriageBadgeClass(
                        selectedRequest.highest_triage
                      )}`}
                    >
                      {selectedRequest.highest_triage} PRIORITY
                    </span>
                    <span className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-foreground dark:bg-slate-700">
                      Requested {new Date(selectedRequest.created_at).toLocaleDateString()}
                    </span>
                    <span className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-foreground dark:bg-slate-800">
                      {selectedRequest.status.toUpperCase()}
                    </span>
                  </div>
                </div>

                {!reviewState.hasReviewed ? (
                  <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                    Review this request to load the patient summary, severity metrics, and recent symptom timeline.
                  </div>
                ) : null}

                {reviewState.detailError ? (
                  <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                    {reviewState.detailError}
                  </div>
                ) : null}

                {reviewState.mailStatus ? (
                  <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                    {reviewState.mailStatus}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void loadRequestDetail()}
                    className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
                  >
                    <TriangleAlert className="h-4 w-4" />
                    {reviewState.hasReviewed ? "Refresh Review" : "Review Request"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void acceptSelectedRequest()}
                    disabled={
                      reviewState.isAccepting ||
                      ["accepted", "completed"].includes(selectedRequest.status)
                    }
                    className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                  >
                    {reviewState.isAccepting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    {["accepted", "completed"].includes(selectedRequest.status)
                      ? "Request Accepted"
                      : "Accept Request"}
                  </button>
                  {selectedRequest.status === "accepted" ? (
                    <button
                      type="button"
                      onClick={() => void completeSelectedRequest()}
                      className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
                    >
                      Complete Consultation
                    </button>
                  ) : null}
                </div>

                {requestDetail ? (
                  <>
                    <div className="rounded-2xl border border-gray-100 bg-slate-50 p-6 dark:border-gray-700 dark:bg-slate-900/60">
                      <div className="flex items-center gap-3">
                        <TriangleAlert className="h-5 w-5 text-primary" />
                        <div>
                          <h3 className="text-lg font-bold text-foreground">
                            AI Summary
                          </h3>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            Source: {requestDetail.summary_source === "huggingface" ? requestDetail.summary_model || "Hugging Face" : "Backend fallback"}
                          </p>
                        </div>
                      </div>
                      <p className="mt-4 text-sm leading-7 text-foreground">
                        {requestDetail.summary_text}
                      </p>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                          Severity Metrics
                        </p>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">High</p>
                            <p className="text-2xl font-bold text-red-600 dark:text-red-300">
                              {requestDetail.triage_metrics.high_count}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Medium</p>
                            <p className="text-2xl font-bold text-amber-600 dark:text-amber-300">
                              {requestDetail.triage_metrics.medium_count}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Low</p>
                            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-300">
                              {requestDetail.triage_metrics.low_count}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Total Entries</p>
                            <p className="text-2xl font-bold text-foreground">
                              {requestDetail.triage_metrics.total_entries}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                          Frequent Symptoms
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          {Object.entries(requestDetail.triage_metrics.symptom_frequency).map(
                            ([symptom, count]) => (
                              <span
                                key={symptom}
                                className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-700 dark:bg-slate-800 dark:text-gray-200"
                              >
                                {symptom} ({count})
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                        Recent Timeline
                      </p>
                      <div className="mt-4 space-y-3">
                        {requestDetail.recent_entries.length ? (
                          requestDetail.recent_entries.map((entry) => (
                            <div
                              key={entry.id}
                              className="rounded-2xl border border-gray-100 bg-white p-4 dark:border-gray-700 dark:bg-slate-800"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-sm font-semibold text-foreground">
                                  {new Date(entry.created_at).toLocaleString()}
                                </p>
                                <span
                                  className={`rounded-full px-3 py-1 text-xs font-semibold ${getTriageBadgeClass(
                                    entry.triage.level
                                  )}`}
                                >
                                  {entry.triage.level}
                                </span>
                              </div>
                              <p className="mt-3 text-sm text-foreground">
                                {entry.raw_transcript}
                              </p>
                              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                                Symptoms: {entry.structured_summary.symptoms.join(", ") || "Not captured"} • Duration: {entry.structured_summary.duration} • Severity: {entry.structured_summary.severity}
                              </p>
                            </div>
                          ))
                        ) : (
                          <div className="rounded-2xl border border-dashed border-gray-200 p-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                            No shared symptom timeline is available for this patient yet.
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                ) : null}

                {["accepted", "completed"].includes(selectedRequest.status) ? (
                  <>
                    <div className="flex flex-wrap gap-3">
                      <a
                        href={selectedRequest.call_room_url || "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
                      >
                        <Video className="h-4 w-4" />
                        Start or Join Video Call
                      </a>
                      <span className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200">
                        Room: {selectedRequest.call_room_id || "Preparing room"}
                      </span>
                      {selectedRequest.prescription_available ? (
                        <button
                          type="button"
                          onClick={() => void downloadPrescription()}
                          className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
                        >
                          Download Prescription PDF
                        </button>
                      ) : null}
                    </div>

                    {reviewState.chatError ? (
                      <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                        {reviewState.chatError}
                      </div>
                    ) : null}

                    {reviewState.chatStatus ? (
                      <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                        {reviewState.chatStatus}
                      </div>
                    ) : null}

                    <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <MessageSquareText className="h-4 w-4 text-primary" />
                        Consultation Chat
                      </div>

                      {reviewState.isLoadingMessages ? (
                        <div className="mt-4 flex items-center gap-3 text-sm text-gray-500 dark:text-gray-400">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Loading messages...
                        </div>
                      ) : null}

                      <div className="mt-4 max-h-80 space-y-3 overflow-y-auto">
                        {messages.length ? (
                          messages.map((message) => (
                            <div
                              key={message.id}
                              className={`rounded-2xl p-4 ${
                                message.sender_role === "doctor"
                                  ? "bg-white dark:bg-slate-800"
                                  : "bg-blue-50 dark:bg-blue-950/30"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-sm font-semibold text-foreground">
                                  {message.sender_name}
                                </p>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                  {new Date(message.created_at).toLocaleString()}
                                </p>
                              </div>
                              <p className="mt-2 text-sm text-foreground">
                                {message.content}
                              </p>
                            </div>
                          ))
                        ) : (
                          <div className="rounded-2xl border border-dashed border-gray-200 p-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                            No messages yet. You can start the consultation conversation here.
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-col gap-3">
                        <textarea
                          value={chatInput}
                          onChange={(event) => setChatInput(event.target.value)}
                          placeholder="Write a message to the patient..."
                          className="min-h-28 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => void sendMessage()}
                          disabled={reviewState.isSendingMessage || !chatInput.trim()}
                          className="inline-flex items-center gap-2 self-start rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                        >
                          {reviewState.isSendingMessage ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : null}
                          Send Message
                        </button>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            Prescription PDF
                          </p>
                          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                            Generate a signed prescription PDF that the patient can download and present at a pharmacy.
                          </p>
                        </div>
                        {selectedRequest.prescription_created_at ? (
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            Generated {new Date(selectedRequest.prescription_created_at).toLocaleString()}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-4 grid gap-3">
                        <textarea
                          value={prescriptionForm.diagnosis}
                          onChange={(event) =>
                            setPrescriptionForm((current) => ({
                              ...current,
                              diagnosis: event.target.value,
                            }))
                          }
                          placeholder="Diagnosis or clinical assessment"
                          className="min-h-24 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-800"
                        />
                        <textarea
                          value={prescriptionForm.medications}
                          onChange={(event) =>
                            setPrescriptionForm((current) => ({
                              ...current,
                              medications: event.target.value,
                            }))
                          }
                          placeholder="Medicines and dosage notes"
                          className="min-h-24 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-800"
                        />
                        <textarea
                          value={prescriptionForm.instructions}
                          onChange={(event) =>
                            setPrescriptionForm((current) => ({
                              ...current,
                              instructions: event.target.value,
                            }))
                          }
                          placeholder="Patient instructions"
                          className="min-h-24 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-800"
                        />
                        <input
                          value={prescriptionForm.signature_name}
                          onChange={(event) =>
                            setPrescriptionForm((current) => ({
                              ...current,
                              signature_name: event.target.value,
                            }))
                          }
                          placeholder="Doctor e-signature name"
                          className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-800"
                        />
                        <div className="flex flex-wrap gap-3">
                          <button
                            type="button"
                            onClick={() => void createPrescription()}
                            className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
                          >
                            Generate Prescription PDF
                          </button>
                          {selectedRequest.prescription_available ? (
                            <button
                              type="button"
                              onClick={() => void downloadPrescription()}
                              className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
                            >
                              Download Existing PDF
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {!reviewState.isLoadingDetail && !selectedRequest ? (
              <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                Select a consultation request to review the patient profile and decide whether to accept it.
              </div>
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
}
