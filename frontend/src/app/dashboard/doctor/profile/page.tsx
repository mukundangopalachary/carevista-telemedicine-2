"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, ShieldCheck, Stethoscope } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  getDoctorSession,
  setDoctorSession,
  type DoctorSession,
} from "@/lib/doctorSession";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type DoctorProfile = DoctorSession & {
  specialty: string | null;
  bio: string | null;
  location: string | null;
  availability_note: string | null;
};

export default function DoctorProfilePage() {
  const router = useRouter();
  const [doctor, setDoctor] = useState<DoctorSession | null>(null);
  const [formState, setFormState] = useState({
    name: "",
    specialty: "",
    bio: "",
    location: "",
    availability_note: "",
  });
  const [saveState, setSaveState] = useState({
    error: null as string | null,
    isLoading: true,
    isSaving: false,
    success: null as string | null,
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

    const loadDoctorProfile = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/doctor/profile`, {
          headers: {
            "X-Doctor-Registration-Number": doctor.registration_number,
          },
        });
        const data = (await response.json()) as DoctorProfile | { detail?: string };

        if (!response.ok) {
          throw new Error(
            "detail" in data && data.detail
              ? data.detail
              : "Doctor profile could not be loaded."
          );
        }

        if (!isActive) {
          return;
        }

        const profile = data as DoctorProfile;
        setFormState({
          name: profile.name || "",
          specialty: profile.specialty || "",
          bio: profile.bio || "",
          location: profile.location || "",
          availability_note: profile.availability_note || "",
        });
        setDoctor(profile);
        setDoctorSession(profile);
        setSaveState((current) => ({
          ...current,
          error: null,
          isLoading: false,
        }));
      } catch (error) {
        if (!isActive) {
          return;
        }

        setSaveState((current) => ({
          ...current,
          error:
            error instanceof Error
              ? error.message
              : "Doctor profile could not be loaded.",
          isLoading: false,
        }));
      }
    };

    void loadDoctorProfile();

    return () => {
      isActive = false;
    };
  }, [doctor?.registration_number]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!doctor) {
      return;
    }

    setSaveState((current) => ({
      ...current,
      error: null,
      isSaving: true,
      success: null,
    }));

    try {
      const response = await fetch(`${API_BASE_URL}/api/doctor/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Doctor-Registration-Number": doctor.registration_number,
        },
        body: JSON.stringify(formState),
      });
      const data = (await response.json()) as DoctorProfile | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Doctor profile could not be saved."
        );
      }

      const profile = data as DoctorProfile;
      setDoctor(profile);
      setDoctorSession(profile);
      setSaveState((current) => ({
        ...current,
        error: null,
        isSaving: false,
        success: "Doctor profile saved.",
      }));
    } catch (error) {
      setSaveState((current) => ({
        ...current,
        error:
          error instanceof Error
            ? error.message
            : "Doctor profile could not be saved.",
        isSaving: false,
        success: null,
      }));
    }
  };

  if (!doctor || saveState.isLoading) {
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
              Doctor Profile
            </p>
            <h1 className="mt-2 text-4xl font-extrabold text-foreground">
              Update your consultation details
            </h1>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
              Add the details patients and consultation-request views should see.
            </p>
          </div>

          <Link
            href="/dashboard/doctor"
            className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>
        </div>

        <form
          onSubmit={handleSave}
          className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr]"
        >
          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex items-center gap-4">
              <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30">
                <Stethoscope className="h-8 w-8" />
              </div>
              <div>
                <h2 className="text-3xl font-extrabold text-foreground">
                  Dr. {formState.name || doctor.name}
                </h2>
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                  Registration: {doctor.registration_number}
                </p>
              </div>
            </div>

            <div className="mt-8 grid gap-4">
              <label className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Full Name
                </p>
                <input
                  type="text"
                  value={formState.name}
                  onChange={(event) =>
                    setFormState((current) => ({
                      ...current,
                      name: event.target.value,
                    }))
                  }
                  className="mt-3 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base font-semibold text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                />
              </label>

              <label className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Specialty
                </p>
                <input
                  type="text"
                  value={formState.specialty}
                  onChange={(event) =>
                    setFormState((current) => ({
                      ...current,
                      specialty: event.target.value,
                    }))
                  }
                  placeholder="General Physician"
                  className="mt-3 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base font-semibold text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                />
              </label>

              <label className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Bio
                </p>
                <textarea
                  value={formState.bio}
                  onChange={(event) =>
                    setFormState((current) => ({
                      ...current,
                      bio: event.target.value,
                    }))
                  }
                  rows={5}
                  placeholder="Briefly describe your experience and consultation focus."
                  className="mt-3 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                />
              </label>
            </div>
          </section>

          <section className="space-y-5">
            <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-start gap-4">
                <div className="rounded-2xl bg-blue-50 p-3 text-blue-500 dark:bg-blue-950/40">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-bold text-foreground">
                    Availability Details
                  </h3>
                  <div className="mt-4 grid gap-4">
                    <input
                      type="text"
                      value={formState.location}
                      onChange={(event) =>
                        setFormState((current) => ({
                          ...current,
                          location: event.target.value,
                        }))
                      }
                      placeholder="Location or clinic"
                      className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      value={formState.availability_note}
                      onChange={(event) =>
                        setFormState((current) => ({
                          ...current,
                          availability_note: event.target.value,
                        }))
                      }
                      placeholder="Available weekdays 10 AM - 5 PM"
                      className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                    />
                  </div>
                </div>
              </div>
            </div>

            {saveState.error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                {saveState.error}
              </div>
            ) : null}

            {saveState.success ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                {saveState.success}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={saveState.isSaving}
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saveState.isSaving ? "Saving..." : "Save Doctor Profile"}
            </button>
          </section>
        </form>
      </main>
    </div>
  );
}
