"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, ClipboardCheck, LogOut, Users } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  clearInstitutionSession,
  getInstitutionSession,
  type InstitutionSession,
} from "@/lib/assistedAccessSession";

export default function InstitutionDashboardPage() {
  const router = useRouter();
  const [institution, setInstitution] = useState<InstitutionSession | null>(null);

  useEffect(() => {
    const session = getInstitutionSession();
    if (!session) {
      router.push("/auth/institution");
      return;
    }
    setInstitution(session);
  }, [router]);

  const handleLogout = () => {
    clearInstitutionSession();
    router.push("/auth/institution");
  };

  if (!institution) {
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
              Institution Dashboard
            </p>
            <h1 className="mt-2 text-4xl font-extrabold text-foreground">
              {institution.organization_name}
            </h1>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
              Registration ID: {institution.registration_id}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Location: {institution.location}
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
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-50 text-purple-500 dark:bg-purple-950/30">
              <Building2 className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Verification Status
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Current status: {institution.verification_status}
            </p>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-500 dark:bg-blue-950/30">
              <Users className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Worker Onboarding
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Health workers can be created from the Assisted Access page using
              this institution registration ID.
            </p>
          </div>

          <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30">
              <ClipboardCheck className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-lg font-bold text-foreground">
              Assisted Mode
            </h2>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Institution authentication is active and ready for the next
              workflow.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
