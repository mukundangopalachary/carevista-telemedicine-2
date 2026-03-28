"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileHeart,
  LogOut,
  Settings,
  ShieldCheck,
  Stethoscope,
  UserRoundSearch,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  clearDoctorSession,
  getDoctorSession,
  type DoctorSession,
} from "@/lib/doctorSession";

export default function DoctorDashboardPage() {
  const router = useRouter();
  const [doctor, setDoctor] = useState<DoctorSession | null>(null);

  useEffect(() => {
    const session = getDoctorSession();

    if (!session) {
      router.push("/auth/doctor");
      return;
    }

    setDoctor(session);
  }, [router]);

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
              Patient AI summaries and symptom timelines are only shown inside consultation request review.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/dashboard/doctor/requests"
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
            >
              <FileHeart className="h-4 w-4" />
              Consultation Requests
            </Link>
            <Link
              href="/dashboard/doctor/profile"
              className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
            >
              <Settings className="h-4 w-4" />
              Doctor Profile
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 rounded-2xl bg-red-50 px-5 py-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Access Guardrail
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Symptom timelines and summaries stay gated behind explicit consultation review.
            </p>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-500 dark:bg-blue-950/30">
              <UserRoundSearch className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Request Review
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Open consultation requests, review patient context, then accept the case when ready.
            </p>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-500 dark:bg-amber-950/30">
              <Stethoscope className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              AI Support
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Llama-backed summaries remain available during request review without surfacing prematurely on the dashboard.
            </p>
          </div>
        </div>

        <section className="mt-8 rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800">
          <h2 className="text-3xl font-extrabold text-foreground">
            Next actions
          </h2>
          <p className="mt-3 max-w-3xl text-sm text-gray-500 dark:text-gray-400">
            Use the consultation request queue to review incoming patients. The doctor dashboard no longer exposes patient summaries or symptom timelines by default.
          </p>

          <div className="mt-6 flex flex-wrap gap-4">
            <Link
              href="/dashboard/doctor/requests"
              className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
            >
              <FileHeart className="h-4 w-4" />
              Open Request Queue
            </Link>
            <Link
              href="/dashboard/doctor/profile"
              className="inline-flex items-center gap-2 rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-900 dark:text-gray-200 dark:hover:bg-slate-700"
            >
              <Settings className="h-4 w-4" />
              Manage Doctor Profile
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
