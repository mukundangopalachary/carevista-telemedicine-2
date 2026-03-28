"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Globe,
  LogOut,
  Save,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { updateProfile } from "firebase/auth";
import { Navbar } from "@/components/Navbar";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { auth } from "@/lib/firebase";

type Preferences = {
  displayName: string;
  notificationsEnabled: boolean;
};

type PatientProfile = {
  uid: string;
  name: string;
  email: string;
  role: string;
  photo_url: string | null;
  age: number | null;
  created_at: string;
};

const PROFILE_PREFERENCES_KEY = "carevista:profile-preferences";
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

export default function ProfilePage() {
  const router = useRouter();
  const { currentUser, loading, logout } = useAuth();
  const { availableLanguages, selectedLanguage, setSelectedLanguage } =
    useLanguage();
  const [displayName, setDisplayName] = useState("");
  const [age, setAge] = useState("");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [saveState, setSaveState] = useState<{
    type: "idle" | "success" | "error";
    message: string;
  }>({
    type: "idle",
    message: "",
  });

  useEffect(() => {
    if (!loading && !currentUser) {
      router.push("/auth/patient");
    }
  }, [currentUser, loading, router]);

  useEffect(() => {
    if (!currentUser) {
      return;
    }

    let isActive = true;

    const loadProfile = async () => {
      setDisplayName(currentUser.displayName || "");

      const storedPreferences = window.localStorage.getItem(
        PROFILE_PREFERENCES_KEY
      );

      if (storedPreferences) {
        try {
          const parsedPreferences = JSON.parse(
            storedPreferences
          ) as Partial<Preferences>;
          if (isActive) {
            setNotificationsEnabled(parsedPreferences.notificationsEnabled ?? true);
          }
        } catch {
          window.localStorage.removeItem(PROFILE_PREFERENCES_KEY);
        }
      }

      try {
        const idToken = await auth.currentUser?.getIdToken();

        if (!idToken) {
          return;
        }

        const response = await fetch(`${API_BASE_URL}/api/patient/profile`, {
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        const data = (await response.json()) as PatientProfile | { detail?: string };

        if (!response.ok || !isActive) {
          return;
        }

        const profile = data as PatientProfile;
        setDisplayName(profile.name || currentUser.displayName || "");
        setAge(
          typeof profile.age === "number" && Number.isFinite(profile.age)
            ? String(profile.age)
            : ""
        );
      } catch {
        // Keep local defaults when profile hydration fails.
      }
    };

    void loadProfile();

    return () => {
      isActive = false;
    };
  }, [currentUser]);

  const handleLogout = async () => {
    await logout();
    router.push("/");
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!currentUser) {
      return;
    }

    setSaveState({
      type: "idle",
      message: "",
    });

    try {
      const trimmedName = displayName.trim();
      const parsedAge = age.trim() ? Number(age.trim()) : null;

      if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 0)) {
        throw new Error("Age must be a valid whole number.");
      }

      await updateProfile(currentUser, {
        displayName: trimmedName || null,
      });

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error("Patient session expired. Sign in again.");
      }

      const response = await fetch(`${API_BASE_URL}/api/patient/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: trimmedName || currentUser.displayName || "Patient",
          age: parsedAge,
        }),
      });
      const data = (await response.json()) as PatientProfile | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Profile settings could not be saved."
        );
      }

      const preferences: Preferences = {
        displayName: trimmedName,
        notificationsEnabled,
      };

      window.localStorage.setItem(
        PROFILE_PREFERENCES_KEY,
        JSON.stringify(preferences)
      );

      setSaveState({
        type: "success",
        message: "Profile settings saved.",
      });
    } catch (error) {
      setSaveState({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Profile settings could not be saved.",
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
        <div className="mb-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">
            Patient Profile
          </p>
          <h1 className="mt-2 text-4xl font-extrabold text-foreground">
            Account settings
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-gray-500 dark:text-gray-400">
            Review your account details, privacy posture, and patient-facing
            preferences from one place.
          </p>
        </div>

        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <form
            onSubmit={handleSave}
            className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-slate-800"
          >
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
              {currentUser.photoURL ? (
                <img
                  src={currentUser.photoURL}
                  alt="Profile"
                  className="h-24 w-24 rounded-full border-2 border-primary object-cover shadow-md"
                />
              ) : (
                <div className="flex h-24 w-24 items-center justify-center rounded-full bg-primary text-3xl font-bold text-white">
                  {currentUser.displayName?.charAt(0) ||
                    currentUser.email?.charAt(0) ||
                    "P"}
                </div>
              )}

              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-foreground">
                  {displayName.trim() || currentUser.displayName || "Patient"}
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {currentUser.email}
                </p>
                <div className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-primary dark:bg-teal-950/40">
                  <ShieldCheck className="h-4 w-4" />
                  Authenticated via Firebase
                </div>
              </div>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <label className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Full Name
                </p>
                <input
                  type="text"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Enter your full name"
                  className="mt-3 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base font-semibold text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                />
              </label>

              <label className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Age
                </p>
                <input
                  type="number"
                  min="0"
                  max="120"
                  value={age}
                  onChange={(event) => setAge(event.target.value)}
                  placeholder="Enter age"
                  className="mt-3 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base font-semibold text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                />
              </label>

              <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Email
                </p>
                <p className="mt-2 break-all text-base font-semibold text-foreground">
                  {currentUser.email || "Not available"}
                </p>
              </div>

              <div className="rounded-2xl border border-gray-100 bg-slate-50 p-5 dark:border-gray-700 dark:bg-slate-900/60">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">
                  Account Type
                </p>
                <p className="mt-2 text-base font-semibold text-foreground">
                  Patient
                </p>
              </div>
            </div>

            {saveState.message ? (
              <div
                className={`mt-6 rounded-2xl border px-4 py-3 text-sm font-medium ${
                  saveState.type === "error"
                    ? "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
                }`}
              >
                {saveState.message}
              </div>
            ) : null}

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700"
              >
                <Save className="h-4 w-4" />
                Save Changes
              </button>
            </div>
          </form>

          <section className="space-y-5">
            <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-start gap-4">
                <div className="rounded-2xl bg-blue-50 p-3 text-blue-500 dark:bg-blue-950/40">
                  <Bell className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">
                    Notifications
                  </h3>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Choose whether this browser should keep appointment and
                    consultation reminders enabled.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setNotificationsEnabled((enabled) => !enabled)
                    }
                    className={`mt-4 inline-flex rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                      notificationsEnabled
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                        : "bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-gray-300"
                    }`}
                  >
                    {notificationsEnabled ? "Enabled" : "Disabled"}
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-start gap-4">
                <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-500 dark:bg-emerald-950/40">
                  <Globe className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">
                    Language Preferences
                  </h3>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Select the interface language you want this patient account
                    to use on this browser.
                  </p>
                  <select
                    value={selectedLanguage}
                    onChange={(event) =>
                      void setSelectedLanguage(event.target.value)
                    }
                    className="mt-4 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-800"
                  >
                    {availableLanguages.map((language) => (
                      <option key={language.code} value={language.code}>
                        {language.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-slate-800">
              <div className="flex items-start gap-4">
                <div className="rounded-2xl bg-purple-50 p-3 text-purple-500 dark:bg-purple-950/40">
                  <UserRound className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-bold text-foreground">
                    Session Controls
                  </h3>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Sign out from this browser when you finish using the patient
                    dashboard.
                  </p>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-100 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
