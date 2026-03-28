"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck, Stethoscope } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { setDoctorSession, type DoctorSession } from "@/lib/doctorSession";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

type AuthMode = "login" | "register";

export default function DoctorAuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loginForm, setLoginForm] = useState({
    registrationNumber: "",
    password: "",
  });
  const [registerForm, setRegisterForm] = useState({
    name: "",
    registrationNumber: "",
    password: "",
    confirmPassword: "",
  });

  const handleDoctorLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/doctor/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          registration_number: loginForm.registrationNumber,
          password: loginForm.password,
        }),
      });

      const data = (await response.json()) as DoctorSession | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Doctor login failed."
        );
      }

      setDoctorSession(data as DoctorSession);
      router.push("/dashboard/doctor");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Doctor login failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleDoctorRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    if (registerForm.password !== registerForm.confirmPassword) {
      setError("Password and New Password must match.");
      setLoading(false);
      return;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/doctor/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: registerForm.name,
          registration_number: registerForm.registrationNumber,
          password: registerForm.password,
          confirm_password: registerForm.confirmPassword,
        }),
      });

      const data = (await response.json()) as DoctorSession | { detail?: string };

      if (!response.ok) {
        throw new Error(
          "detail" in data && data.detail
            ? data.detail
            : "Doctor registration failed."
        );
      }

      setSuccess("Doctor account created. You can log in now.");
      setMode("login");
      setLoginForm({
        registrationNumber: registerForm.registrationNumber,
        password: "",
      });
      setRegisterForm({
        name: "",
        registrationNumber: "",
        password: "",
        confirmPassword: "",
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Doctor registration failed."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background bg-grid-pattern flex flex-col transition-colors duration-300">
      <Navbar />

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-6xl gap-8 lg:grid-cols-[0.95fr_1.05fr]">
          <section className="rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-8 shadow-sm dark:border-emerald-900/40 dark:from-slate-900 dark:via-slate-800 dark:to-emerald-950/40">
            <div className="inline-flex rounded-2xl bg-white/80 p-4 text-emerald-600 shadow-sm dark:bg-slate-800/80 dark:text-emerald-400">
              <Stethoscope className="h-8 w-8" />
            </div>
            <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-foreground">
              Doctor access
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-gray-600 dark:text-gray-300">
              Register once with your name, medical registration number, and a
              backend-verified password. After that, login only needs your
              registration number and password.
            </p>

            <div className="mt-8 space-y-4">
              <div className="rounded-2xl border border-white/70 bg-white/80 p-5 dark:border-slate-700 dark:bg-slate-800/80">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-1 h-5 w-5 text-emerald-500" />
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Backend password verification
                    </h2>
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      Passwords are hashed in the backend with a per-account
                      salt before they are stored.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/70 bg-white/80 p-5 dark:border-slate-700 dark:bg-slate-800/80">
                <h2 className="text-sm font-semibold text-foreground">
                  Current flow
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Registration creates the doctor account. Login verifies the
                  password through FastAPI and opens the doctor dashboard.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.1)] dark:border-gray-700 dark:bg-slate-800 dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.4)]">
            <div className="grid grid-cols-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900/70">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                  setSuccess(null);
                }}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  mode === "login"
                    ? "bg-white text-foreground shadow-sm dark:bg-slate-700"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                  setSuccess(null);
                }}
                className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
                  mode === "register"
                    ? "bg-white text-foreground shadow-sm dark:bg-slate-700"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                Register
              </button>
            </div>

            <div className="mt-8">
              <h2 className="text-3xl font-extrabold text-foreground">
                {mode === "login" ? "Doctor Login" : "Doctor Registration"}
              </h2>
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                {mode === "login"
                  ? "Use your registration number and password to continue."
                  : "Create a doctor account with backend-managed password security."}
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

            {mode === "login" ? (
              <form onSubmit={handleDoctorLogin} className="mt-8 space-y-5">
                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Registration Number
                  </span>
                  <input
                    type="text"
                    required
                    value={loginForm.registrationNumber}
                    onChange={(event) =>
                      setLoginForm((current) => ({
                        ...current,
                        registrationNumber: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter registration number"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Password
                  </span>
                  <input
                    type="password"
                    required
                    value={loginForm.password}
                    onChange={(event) =>
                      setLoginForm((current) => ({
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
              <form onSubmit={handleDoctorRegister} className="mt-8 space-y-5">
                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Name
                  </span>
                  <input
                    type="text"
                    required
                    value={registerForm.name}
                    onChange={(event) =>
                      setRegisterForm((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter full name"
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-semibold text-foreground">
                    Registration Number
                  </span>
                  <input
                    type="text"
                    required
                    value={registerForm.registrationNumber}
                    onChange={(event) =>
                      setRegisterForm((current) => ({
                        ...current,
                        registrationNumber: event.target.value,
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary dark:border-gray-600 dark:bg-slate-900"
                    placeholder="Enter registration number"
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
                    value={registerForm.password}
                    onChange={(event) =>
                      setRegisterForm((current) => ({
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
                    value={registerForm.confirmPassword}
                    onChange={(event) =>
                      setRegisterForm((current) => ({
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
