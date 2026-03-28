"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2, ShieldCheck, Users } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import {
  setInstitutionSession,
  setWorkerSession,
  type InstitutionSession,
  type WorkerSession,
} from "@/lib/assistedAccessSession";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type ActorMode = "institution" | "worker";
type AuthMode = "login" | "register";

export default function InstitutionAuthPage() {
  const router = useRouter();
  const [actorMode, setActorMode] = useState<ActorMode>("institution");
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [institutionLoginForm, setInstitutionLoginForm] = useState({
    registrationId: "",
    password: "",
  });
  const [institutionRegisterForm, setInstitutionRegisterForm] = useState({
    organizationName: "",
    registrationId: "",
    location: "",
    password: "",
    confirmPassword: "",
  });
  const [workerLoginForm, setWorkerLoginForm] = useState({
    institutionRegistrationId: "",
    workerId: "",
    password: "",
  });
  const [workerRegisterForm, setWorkerRegisterForm] = useState({
    institutionRegistrationId: "",
    workerName: "",
    workerId: "",
    password: "",
    confirmPassword: "",
  });

  const resetStatus = () => {
    setError(null);
    setSuccess(null);
  };

  const handleInstitutionLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    resetStatus();

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/institution/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registration_id: institutionLoginForm.registrationId,
          password: institutionLoginForm.password,
        }),
      });

      const data = (await response.json()) as
        | InstitutionSession
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Institution login failed."
        );
      }

      setInstitutionSession(data as InstitutionSession);
      router.push("/dashboard/institution");
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Institution login failed."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleInstitutionRegister = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setLoading(true);
    resetStatus();

    if (
      institutionRegisterForm.password !== institutionRegisterForm.confirmPassword
    ) {
      setError("Password and New Password must match.");
      setLoading(false);
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/auth/institution/register`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organization_name: institutionRegisterForm.organizationName,
            registration_id: institutionRegisterForm.registrationId,
            location: institutionRegisterForm.location,
            password: institutionRegisterForm.password,
            confirm_password: institutionRegisterForm.confirmPassword,
          }),
        }
      );

      const data = (await response.json()) as
        | InstitutionSession
        | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Institution registration failed."
        );
      }

      setSuccess("Institution registered. You can log in now.");
      setAuthMode("login");
      setInstitutionLoginForm({
        registrationId: institutionRegisterForm.registrationId,
        password: "",
      });
      setInstitutionRegisterForm({
        organizationName: "",
        registrationId: "",
        location: "",
        password: "",
        confirmPassword: "",
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Institution registration failed."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleWorkerLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    resetStatus();

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/worker/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institution_registration_id: workerLoginForm.institutionRegistrationId,
          worker_id: workerLoginForm.workerId,
          password: workerLoginForm.password,
        }),
      });

      const data = (await response.json()) as WorkerSession | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail ? data.detail : "Worker login failed."
        );
      }

      setWorkerSession(data as WorkerSession);
      router.push("/dashboard/worker");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Worker login failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleWorkerRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    resetStatus();

    if (workerRegisterForm.password !== workerRegisterForm.confirmPassword) {
      setError("Password and New Password must match.");
      setLoading(false);
      return;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/worker/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institution_registration_id:
            workerRegisterForm.institutionRegistrationId,
          worker_name: workerRegisterForm.workerName,
          worker_id: workerRegisterForm.workerId,
          password: workerRegisterForm.password,
          confirm_password: workerRegisterForm.confirmPassword,
        }),
      });

      const data = (await response.json()) as WorkerSession | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Worker registration failed."
        );
      }

      setSuccess("Health worker account created. Login is ready now.");
      setAuthMode("login");
      setWorkerLoginForm({
        institutionRegistrationId:
          workerRegisterForm.institutionRegistrationId,
        workerId: workerRegisterForm.workerId,
        password: "",
      });
      setWorkerRegisterForm({
        institutionRegistrationId: "",
        workerName: "",
        workerId: "",
        password: "",
        confirmPassword: "",
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Worker registration failed.");
    } finally {
      setLoading(false);
    }
  };

  const isInstitutionMode = actorMode === "institution";

  return (
    <div className="min-h-screen bg-background bg-grid-pattern flex flex-col transition-colors duration-300">
      <Navbar />

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-6xl gap-8 lg:grid-cols-[0.95fr_1.05fr]">
          <section className="rounded-3xl border border-purple-100 bg-gradient-to-br from-purple-50 via-white to-cyan-50 p-8 shadow-sm dark:border-purple-900/40 dark:from-slate-900 dark:via-slate-800 dark:to-cyan-950/40">
            <div className="inline-flex rounded-2xl bg-white/80 p-4 text-purple-600 shadow-sm dark:bg-slate-800/80 dark:text-purple-400">
              {isInstitutionMode ? (
                <Building2 className="h-8 w-8" />
              ) : (
                <Users className="h-8 w-8" />
              )}
            </div>

            <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-foreground">
              Assisted access
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-gray-600 dark:text-gray-300">
              PHCs and NGOs can register institutions, then onboard health
              workers under the institution registration ID. Passwords are
              verified only in the backend.
            </p>

            <div className="mt-8 space-y-4">
              <div className="rounded-2xl border border-white/70 bg-white/80 p-5 dark:border-slate-700 dark:bg-slate-800/80">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-1 h-5 w-5 text-purple-500" />
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Institution-worker mapping enforced
                    </h2>
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      Worker accounts are tied to a specific institution
                      registration ID and cannot authenticate without that link.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/70 bg-white/80 p-5 dark:border-slate-700 dark:bg-slate-800/80">
                <h2 className="text-sm font-semibold text-foreground">
                  Demo verification behavior
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  New institutions are marked verified immediately so worker
                  onboarding can be tested end to end right now.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.1)] dark:border-gray-700 dark:bg-slate-800 dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.4)]">
            <div className="grid grid-cols-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900/70">
              <button
                type="button"
                onClick={() => {
                  setActorMode("institution");
                  setAuthMode("login");
                  resetStatus();
                }}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  isInstitutionMode
                    ? "bg-white text-foreground shadow-sm dark:bg-slate-700"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Institution
              </button>
              <button
                type="button"
                onClick={() => {
                  setActorMode("worker");
                  setAuthMode("login");
                  resetStatus();
                }}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  !isInstitutionMode
                    ? "bg-white text-foreground shadow-sm dark:bg-slate-700"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Health Worker
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900/70">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  resetStatus();
                }}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  authMode === "login"
                    ? "bg-white text-foreground shadow-sm dark:bg-slate-700"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("register");
                  resetStatus();
                }}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  authMode === "register"
                    ? "bg-white text-foreground shadow-sm dark:bg-slate-700"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Register
              </button>
            </div>

            <div className="mt-8">
              <h2 className="text-3xl font-extrabold text-foreground">
                {isInstitutionMode
                  ? authMode === "login"
                    ? "Institution Login"
                    : "Institution Registration"
                  : authMode === "login"
                    ? "Health Worker Login"
                    : "Health Worker Registration"}
              </h2>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                {isInstitutionMode
                  ? authMode === "login"
                    ? "Use the institution registration ID and password."
                    : "Register a PHC or NGO first, then onboard workers under it."
                  : authMode === "login"
                    ? "Worker login requires institution registration ID, worker ID, and password."
                    : "Create a worker account under an already verified institution."}
              </p>
            </div>

            {success ? (
              <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                {success}
              </div>
            ) : null}

            {error ? (
              <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                {error}
              </div>
            ) : null}

            {isInstitutionMode ? (
              authMode === "login" ? (
                <form onSubmit={handleInstitutionLogin} className="mt-8 space-y-5">
                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      Registration ID
                    </span>
                    <input
                      type="text"
                      required
                      value={institutionLoginForm.registrationId}
                      onChange={(event) =>
                        setInstitutionLoginForm((current) => ({
                          ...current,
                          registrationId: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Enter institution registration ID"
                    />
                  </label>

                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      Password
                    </span>
                    <input
                      type="password"
                      required
                      value={institutionLoginForm.password}
                      onChange={(event) =>
                        setInstitutionLoginForm((current) => ({
                          ...current,
                          password: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Enter password"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                    {loading ? "Verifying..." : "Login"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleInstitutionRegister} className="mt-8 space-y-5">
                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      Organization Name
                    </span>
                    <input
                      type="text"
                      required
                      value={institutionRegisterForm.organizationName}
                      onChange={(event) =>
                        setInstitutionRegisterForm((current) => ({
                          ...current,
                          organizationName: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Enter organization name"
                    />
                  </label>

                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      Registration ID
                    </span>
                    <input
                      type="text"
                      required
                      value={institutionRegisterForm.registrationId}
                      onChange={(event) =>
                        setInstitutionRegisterForm((current) => ({
                          ...current,
                          registrationId: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Enter registration ID"
                    />
                  </label>

                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      Location
                    </span>
                    <input
                      type="text"
                      required
                      value={institutionRegisterForm.location}
                      onChange={(event) =>
                        setInstitutionRegisterForm((current) => ({
                          ...current,
                          location: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Enter district or city"
                    />
                  </label>

                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      Password
                    </span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={institutionRegisterForm.password}
                      onChange={(event) =>
                        setInstitutionRegisterForm((current) => ({
                          ...current,
                          password: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Create password"
                    />
                  </label>

                  <label className="block">
                    <span className="text-sm font-semibold text-foreground">
                      New Password
                    </span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={institutionRegisterForm.confirmPassword}
                      onChange={(event) =>
                        setInstitutionRegisterForm((current) => ({
                          ...current,
                          confirmPassword: event.target.value,
                        }))
                      }
                      className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                      placeholder="Re-enter password"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                    {loading ? "Creating account..." : "Register"}
                  </button>
                </form>
              )
            ) : authMode === "login" ? (
              <form onSubmit={handleWorkerLogin} className="mt-8 space-y-5">
                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Institution Registration ID
                  </span>
                  <input
                    type="text"
                    required
                    value={workerLoginForm.institutionRegistrationId}
                    onChange={(event) =>
                      setWorkerLoginForm((current) => ({
                        ...current,
                        institutionRegistrationId: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter institution registration ID"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Worker ID
                  </span>
                  <input
                    type="text"
                    required
                    value={workerLoginForm.workerId}
                    onChange={(event) =>
                      setWorkerLoginForm((current) => ({
                        ...current,
                        workerId: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter worker ID"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Password
                  </span>
                  <input
                    type="password"
                    required
                    value={workerLoginForm.password}
                    onChange={(event) =>
                      setWorkerLoginForm((current) => ({
                        ...current,
                        password: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter password"
                  />
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                  {loading ? "Verifying..." : "Login"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleWorkerRegister} className="mt-8 space-y-5">
                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Institution Registration ID
                  </span>
                  <input
                    type="text"
                    required
                    value={workerRegisterForm.institutionRegistrationId}
                    onChange={(event) =>
                      setWorkerRegisterForm((current) => ({
                        ...current,
                        institutionRegistrationId: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter institution registration ID"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Worker Name
                  </span>
                  <input
                    type="text"
                    required
                    value={workerRegisterForm.workerName}
                    onChange={(event) =>
                      setWorkerRegisterForm((current) => ({
                        ...current,
                        workerName: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter worker name"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Worker ID
                  </span>
                  <input
                    type="text"
                    required
                    value={workerRegisterForm.workerId}
                    onChange={(event) =>
                      setWorkerRegisterForm((current) => ({
                        ...current,
                        workerId: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Create worker ID"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Password
                  </span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={workerRegisterForm.password}
                    onChange={(event) =>
                      setWorkerRegisterForm((current) => ({
                        ...current,
                        password: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Create password"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    New Password
                  </span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={workerRegisterForm.confirmPassword}
                    onChange={(event) =>
                      setWorkerRegisterForm((current) => ({
                        ...current,
                        confirmPassword: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Re-enter password"
                  />
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                  {loading ? "Creating account..." : "Register"}
                </button>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
