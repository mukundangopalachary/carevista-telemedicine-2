"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarCheck2,
  Loader2,
  MapPin,
  MessageSquareText,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Video,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/contexts/AuthContext";
import { auth } from "@/lib/firebase";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type DoctorDirectoryEntry = {
  id: string;
  name: string;
  registration_number: string;
  role: string;
  created_at: string;
  specialty: string | null;
  bio: string | null;
  location: string | null;
  availability_note: string | null;
};

type ConsultationSummary = {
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

type ConsultationSelectionResponse = {
  id: string;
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

type ConsultationMessage = {
  id: string;
  sender_role: "patient" | "doctor";
  sender_id: string;
  sender_name: string;
  content: string;
  created_at: string;
};

type ConsultationMessagesResponse = {
  consultation_request_id: string;
  status: string;
  call_room_id: string | null;
  call_room_url: string | null;
  messages: ConsultationMessage[];
};

export default function ConsultationPage() {
  const router = useRouter();
  const { currentUser, loading } = useAuth();
  const [doctors, setDoctors] = useState<DoctorDirectoryEntry[]>([]);
  const [selectedDoctor, setSelectedDoctor] =
    useState<DoctorDirectoryEntry | null>(null);
  const [consultations, setConsultations] = useState<ConsultationSummary[]>([]);
  const [selectedConsultation, setSelectedConsultation] =
    useState<ConsultationSummary | null>(null);
  const [messages, setMessages] = useState<ConsultationMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [pageState, setPageState] = useState<{
    error: string | null;
    isLoadingDoctors: boolean;
    isLoadingConsultations: boolean;
    isSubmittingRequest: boolean;
    success: string | null;
    chatError: string | null;
    chatStatus: string | null;
    isLoadingMessages: boolean;
    isSendingMessage: boolean;
  }>({
    error: null,
    isLoadingDoctors: true,
    isLoadingConsultations: true,
    isSubmittingRequest: false,
    success: null,
    chatError: null,
    chatStatus: null,
    isLoadingMessages: false,
    isSendingMessage: false,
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

  useEffect(() => {
    if (!currentUser) {
      return;
    }

    let isActive = true;

    const loadDoctors = async () => {
      setPageState((current) => ({
        ...current,
        error: null,
        isLoadingDoctors: true,
      }));

      try {
        const idToken = await getIdToken();
        const response = await fetch(`${API_BASE_URL}/api/doctors`, {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        const data = (await response.json()) as
          | { doctors: DoctorDirectoryEntry[]; detail?: string }
          | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Doctors could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const nextDoctors = (data as { doctors: DoctorDirectoryEntry[] }).doctors;
        setDoctors(nextDoctors);
        setSelectedDoctor((current) => current || nextDoctors[0] || null);
        setPageState((current) => ({
          ...current,
          isLoadingDoctors: false,
        }));
      } catch (error) {
        if (!isActive) {
          return;
        }

        setPageState((current) => ({
          ...current,
          error: error instanceof Error ? error.message : "Doctors could not be loaded.",
          isLoadingDoctors: false,
        }));
      }
    };

    const loadConsultations = async () => {
      setPageState((current) => ({
        ...current,
        error: null,
        isLoadingConsultations: true,
      }));

      try {
        const idToken = await getIdToken();
        const response = await fetch(`${API_BASE_URL}/api/patient/consultations`, {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        const data = (await response.json()) as
          | { consultations: ConsultationSummary[]; detail?: string }
          | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Consultations could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const nextConsultations = (data as { consultations: ConsultationSummary[] })
          .consultations;
        setConsultations(nextConsultations);
        setSelectedConsultation((current) => {
          if (!current) {
            return nextConsultations[0] || null;
          }

          return (
            nextConsultations.find(
              (consultation) =>
                consultation.consultation_request_id ===
                current.consultation_request_id
            ) ||
            nextConsultations[0] ||
            null
          );
        });
        setPageState((current) => ({
          ...current,
          isLoadingConsultations: false,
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
              : "Consultations could not be loaded.",
          isLoadingConsultations: false,
        }));
      }
    };

    void Promise.all([loadDoctors(), loadConsultations()]);

    return () => {
      isActive = false;
    };
  }, [currentUser]);

  useEffect(() => {
    if (
      !selectedConsultation ||
      !["accepted", "completed"].includes(selectedConsultation.status)
    ) {
      setMessages([]);
      setChatInput("");
      setPageState((current) => ({
        ...current,
        chatError: null,
        chatStatus: null,
        isLoadingMessages: false,
        isSendingMessage: false,
      }));
      return;
    }

    let isActive = true;

    const loadMessages = async () => {
      setPageState((current) => ({
        ...current,
        chatError: null,
        isLoadingMessages: true,
      }));

      try {
        const idToken = await getIdToken();
        const response = await fetch(
          `${API_BASE_URL}/api/patient/consultations/${selectedConsultation.consultation_request_id}/messages`,
          {
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
          }
        );
        const data = (await response.json()) as
          | ConsultationMessagesResponse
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

        const nextData = data as ConsultationMessagesResponse;
        setMessages(nextData.messages);
        setSelectedConsultation((current) =>
          current
            ? {
                ...current,
                call_room_id: nextData.call_room_id,
                call_room_url: nextData.call_room_url,
                status: nextData.status,
                chat_enabled: ["accepted", "completed"].includes(nextData.status),
              }
            : current
        );
        setPageState((current) => ({
          ...current,
          isLoadingMessages: false,
        }));
      } catch (error) {
        if (!isActive) {
          return;
        }

        setPageState((current) => ({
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
  }, [selectedConsultation?.consultation_request_id, selectedConsultation?.status]);

  const handleChooseDoctor = async () => {
    if (!selectedDoctor) {
      return;
    }

    setPageState((current) => ({
      ...current,
      error: null,
      isSubmittingRequest: true,
      success: null,
    }));

    try {
      const idToken = await getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/patient/consultations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          doctor_registration_number: selectedDoctor.registration_number,
        }),
      });
      const data = (await response.json()) as
        | ConsultationSelectionResponse
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Consultation request could not be created."
        );
      }

      const createdConsultation = data as ConsultationSelectionResponse;
      const consultation: ConsultationSummary = {
        consultation_request_id: createdConsultation.id,
        patient_uid: createdConsultation.patient_uid,
        patient_name: createdConsultation.patient_name,
        patient_email: createdConsultation.patient_email,
        patient_age: createdConsultation.patient_age,
        doctor_registration_number: createdConsultation.doctor_registration_number,
        doctor_name: createdConsultation.doctor_name,
        status: createdConsultation.status,
        created_at: createdConsultation.created_at,
        updated_at: createdConsultation.updated_at,
        chat_enabled: createdConsultation.chat_enabled,
        call_room_id: createdConsultation.call_room_id,
        call_room_url: createdConsultation.call_room_url,
        prescription_available: createdConsultation.prescription_available,
        prescription_created_at: createdConsultation.prescription_created_at,
      };
      setConsultations((current) => [consultation, ...current]);
      setSelectedConsultation(consultation);
      setPageState((current) => ({
        ...current,
        isSubmittingRequest: false,
        success: `Consultation request submitted to ${selectedDoctor.name} and marked as pending.`,
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? error.message
            : "Consultation request could not be created.",
        isSubmittingRequest: false,
        success: null,
      }));
    }
  };

  const handleSendMessage = async () => {
    if (!selectedConsultation || !chatInput.trim()) {
      return;
    }

    setPageState((current) => ({
      ...current,
      chatError: null,
      chatStatus: null,
      isSendingMessage: true,
    }));

    try {
      const idToken = await getIdToken();
      const response = await fetch(
        `${API_BASE_URL}/api/patient/consultations/${selectedConsultation.consultation_request_id}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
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
      setPageState((current) => ({
        ...current,
        isSendingMessage: false,
        chatStatus: "Message sent.",
      }));
    } catch (error) {
      setPageState((current) => ({
        ...current,
        chatError:
          error instanceof Error ? error.message : "Message could not be sent.",
        isSendingMessage: false,
      }));
    }
  };

  const downloadPrescription = async () => {
    if (!selectedConsultation) {
      return;
    }

    try {
      const idToken = await getIdToken();
      const response = await fetch(
        `${API_BASE_URL}/api/patient/consultations/${selectedConsultation.consultation_request_id}/prescription`,
        {
          headers: {
            Authorization: `Bearer ${idToken}`,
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
      link.download = `prescription-${selectedConsultation.consultation_request_id}.pdf`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setPageState((current) => ({
        ...current,
        chatError:
          error instanceof Error
            ? error.message
            : "Prescription could not be downloaded.",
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
        <div className="mb-10 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
            Consultation
          </p>
          <h1 className="mt-2 text-4xl font-extrabold text-foreground">
            Doctor selection and follow-up
          </h1>
          <p className="mt-3 max-w-3xl text-sm text-gray-500 dark:text-gray-400">
            Choose a doctor, submit a consultation request, and once it is accepted
            continue through secure consultation chat and a video-call room.
          </p>
        </div>

        {pageState.error ? (
          <div className="mb-8 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
            {pageState.error}
          </div>
        ) : null}

        {pageState.success ? (
          <div className="mb-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
            {pageState.success}
          </div>
        ) : null}

        <div className="grid gap-8 xl:grid-cols-[0.95fr_1.05fr]">
          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-500 dark:bg-emerald-950/30">
                <Stethoscope className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-foreground">
                  Doctor Directory
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Browse doctor profiles and create a new consultation request.
                </p>
              </div>
            </div>

            {pageState.isLoadingDoctors ? (
              <div className="mt-6 flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading doctors...
              </div>
            ) : null}

            {!pageState.isLoadingDoctors && !doctors.length ? (
              <div className="mt-6 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                No doctor accounts are available yet.
              </div>
            ) : null}

            {!pageState.isLoadingDoctors && doctors.length ? (
              <div className="mt-6 space-y-3">
                {doctors.map((doctor) => (
                  <button
                    key={doctor.registration_number}
                    type="button"
                    onClick={() => setSelectedDoctor(doctor)}
                    className={`w-full rounded-2xl border p-5 text-left transition-colors ${
                      selectedDoctor?.registration_number ===
                      doctor.registration_number
                        ? "border-primary bg-teal-50 dark:bg-teal-950/30"
                        : "border-gray-100 bg-slate-50 hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-primary dark:bg-slate-800">
                        <UserRound className="h-6 w-6" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-lg font-bold text-foreground">
                            Dr. {doctor.name}
                          </h3>
                          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-500 dark:bg-slate-800 dark:text-gray-300">
                            {doctor.specialty || "General Consultation"}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                          Registration: {doctor.registration_number}
                        </p>
                        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                          {doctor.bio ||
                            "Doctor profile details will expand as more fields are added to the directory."}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </section>

          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-blue-50 p-3 text-blue-500 dark:bg-blue-950/30">
                <CalendarCheck2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-foreground">
                  Consultation Preview
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Review the selected doctor before submitting your request.
                </p>
              </div>
            </div>

            {selectedDoctor ? (
              <div className="mt-6 space-y-5">
                <div className="rounded-2xl border border-gray-100 bg-slate-50 p-6 dark:border-gray-700 dark:bg-slate-900/60">
                  <div className="flex items-center gap-4">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-primary dark:bg-slate-800">
                      <Stethoscope className="h-7 w-7" />
                    </div>
                    <div>
                      <h3 className="text-3xl font-extrabold text-foreground">
                        Dr. {selectedDoctor.name}
                      </h3>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        {selectedDoctor.specialty || "General Consultation"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Registration Number
                    </p>
                    <p className="mt-3 text-sm font-semibold text-foreground">
                      {selectedDoctor.registration_number}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                      Availability
                    </p>
                    <p className="mt-3 text-sm font-semibold text-foreground">
                      {selectedDoctor.availability_note || "Availability will be coordinated after approval."}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <MapPin className="h-4 w-4 text-primary" />
                    Location
                  </div>
                  <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
                    {selectedDoctor.location || "Location not provided"}
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    Notes
                  </div>
                  <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
                    {selectedDoctor.bio ||
                      "This doctor can review your shared symptom history once the consultation is accepted."}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleChooseDoctor()}
                  disabled={pageState.isSubmittingRequest}
                  className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                >
                  {pageState.isSubmittingRequest ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Request Consultation
                </button>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                Choose a doctor from the directory to preview consultation details.
              </div>
            )}
          </section>
        </div>

        <section className="mt-8 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-amber-50 p-3 text-amber-500 dark:bg-amber-950/30">
              <MessageSquareText className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-foreground">
                Your Consultations
              </h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Accepted consultations unlock doctor chat and a video-call room.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-8 xl:grid-cols-[0.8fr_1.2fr]">
            <div>
              {pageState.isLoadingConsultations ? (
                <div className="flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading consultation requests...
                </div>
              ) : null}

              {!pageState.isLoadingConsultations && !consultations.length ? (
                <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  You have not created any consultation requests yet.
                </div>
              ) : null}

              {!pageState.isLoadingConsultations && consultations.length ? (
                <div className="space-y-3">
                  {consultations.map((consultation) => (
                    <button
                      key={consultation.consultation_request_id}
                      type="button"
                      onClick={() => setSelectedConsultation(consultation)}
                      className={`w-full rounded-2xl border p-5 text-left transition-colors ${
                        selectedConsultation?.consultation_request_id ===
                        consultation.consultation_request_id
                          ? "border-primary bg-teal-50 dark:bg-teal-950/30"
                          : "border-gray-100 bg-slate-50 hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900/60 dark:hover:bg-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-lg font-bold text-foreground">
                          Dr. {consultation.doctor_name}
                        </h3>
                        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-600 dark:bg-slate-800 dark:text-gray-200">
                          {consultation.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                        Requested {new Date(consultation.created_at).toLocaleString()}
                      </p>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div>
              {selectedConsultation ? (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-gray-100 bg-slate-50 p-6 dark:border-gray-700 dark:bg-slate-900/60">
                    <h3 className="text-2xl font-extrabold text-foreground">
                      Dr. {selectedConsultation.doctor_name}
                    </h3>
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                      Status: {selectedConsultation.status.toUpperCase()}
                    </p>
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                      Last update:{" "}
                      {new Date(
                        selectedConsultation.updated_at ||
                          selectedConsultation.created_at
                      ).toLocaleString()}
                    </p>
                  </div>

                  {!["accepted", "completed"].includes(selectedConsultation.status) ? (
                    <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                      This consultation is still pending. Chat and video call will
                      become available once the doctor accepts the request.
                    </div>
                  ) : null}

                  {["accepted", "completed"].includes(selectedConsultation.status) ? (
                    <>
                      <div className="flex flex-wrap gap-3">
                        <a
                          href={selectedConsultation.call_room_url || "#"}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
                        >
                          <Video className="h-4 w-4" />
                          Join Video Call
                        </a>
                        <span className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200">
                          Room: {selectedConsultation.call_room_id || "Preparing room"}
                        </span>
                        {selectedConsultation.prescription_available ? (
                          <button
                            type="button"
                            onClick={() => void downloadPrescription()}
                            className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
                          >
                            Download Prescription
                          </button>
                        ) : null}
                      </div>

                      {pageState.chatError ? (
                        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                          {pageState.chatError}
                        </div>
                      ) : null}

                      {pageState.chatStatus ? (
                        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                          {pageState.chatStatus}
                        </div>
                      ) : null}

                      <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <MessageSquareText className="h-4 w-4 text-primary" />
                          Consultation Chat
                        </div>

                        {pageState.isLoadingMessages ? (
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
                                  message.sender_role === "patient"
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
                            placeholder="Write a message to your doctor..."
                            className="min-h-28 rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSendMessage()}
                            disabled={pageState.isSendingMessage || !chatInput.trim()}
                            className="inline-flex items-center gap-2 self-start rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-teal-300 dark:disabled:bg-teal-800"
                          >
                            {pageState.isSendingMessage ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : null}
                            Send Message
                          </button>
                        </div>
                      </div>
                    </>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-gray-200 p-6 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                  Select one of your consultation requests to track its status and continue once it is accepted.
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
