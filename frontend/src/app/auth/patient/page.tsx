"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { Navbar } from "@/components/Navbar";
import { UserRound, Loader2 } from "lucide-react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

const EXTENSION_MESSAGE_CHANNEL_ERROR =
  "A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received";

function isKnownExtensionMessageChannelError(reason: unknown) {
  return (
    reason instanceof Error &&
    reason.message.includes(EXTENSION_MESSAGE_CHANNEL_ERROR)
  );
}

export default function PatientAuthPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const isMountedRef = useRef(false);
  const hasHandledSignInRef = useRef(false);

  const completePatientSignIn = useEffectEvent(async (user: User) => {
    if (!isMountedRef.current || hasHandledSignInRef.current) {
      return;
    }

    hasHandledSignInRef.current = true;
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const idToken = await user.getIdToken();

      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/patient`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
        });

        if (!res.ok) {
          let detail = "Patient profile could not be synced with the backend.";

          try {
            const data = await res.json();
            detail = data.detail || detail;
          } catch {
            // Keep fallback detail when the backend response is not JSON.
          }

          if (isMountedRef.current) {
            setNotice(`${detail} You are still signed in locally.`);
          }
        }
      } catch {
        if (isMountedRef.current) {
          setNotice(
            "Backend is unreachable right now. You are signed in locally, but patient profile sync was skipped."
          );
        }
      }

      router.push("/dashboard/patient");
    } catch (err: unknown) {
      hasHandledSignInRef.current = false;

      if (!isMountedRef.current) {
        return;
      }

      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("An unexpected error occurred.");
      }
      setLoading(false);
    }
  });

  useEffect(() => {
    isMountedRef.current = true;

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isKnownExtensionMessageChannelError(event.reason)) {
        event.preventDefault();
      }
    };

    if (auth.currentUser) {
      void completePatientSignIn(auth.currentUser);
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        void completePatientSignIn(user);
      }
    });

    window.addEventListener("unhandledrejection", handleUnhandledRejection);

    return () => {
      isMountedRef.current = false;
      unsubscribe();
      window.removeEventListener(
        "unhandledrejection",
        handleUnhandledRejection
      );
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        prompt: "select_account",
      });

      const result = await signInWithPopup(auth, provider);

      if (isMountedRef.current) {
        await completePatientSignIn(result.user);
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        if (err.message.includes("popup-closed-by-user")) {
          setError("Sign-in was cancelled.");
        } else if (isKnownExtensionMessageChannelError(err)) {
          setNotice(
            "Google sign-in completed, but a browser extension interrupted the popup response. Try again in a browser window with extensions disabled if this keeps happening."
          );
        } else {
          setError(err.message);
        }
      } else {
        setError("An unexpected error occurred.");
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background bg-grid-pattern flex flex-col transition-colors duration-300">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4">
        <div className="w-full max-w-md">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-10 border border-gray-100 dark:border-gray-700 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.1)] dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.4)]">
            <div className="flex justify-center mb-6">
              <div className="w-20 h-20 rounded-2xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center">
                <UserRound className="w-10 h-10 text-blue-500" />
              </div>
            </div>

            <h1 className="text-3xl font-extrabold text-center text-foreground mb-2">
              Patient Login
            </h1>
            <p className="text-center text-gray-500 dark:text-gray-400 text-sm mb-8">
              Sign in securely with your Google account to access consultations, medical records, and symptom tracking.
            </p>

            {notice ? (
              <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-700 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                {notice}
              </div>
            ) : null}

            {error ? (
              <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl text-red-600 dark:text-red-400 text-sm text-center">
                {error}
              </div>
            ) : null}

            <button
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 px-6 py-4 rounded-xl bg-white dark:bg-slate-700 border border-gray-200 dark:border-gray-600 text-foreground font-semibold text-base hover:bg-gray-50 dark:hover:bg-slate-600 transition-all hover:shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
              )}
              {loading ? "Signing in..." : "Sign in with Google"}
            </button>

            <p className="mt-6 text-center text-xs text-gray-400 dark:text-gray-500">
              By signing in, you agree to our Terms of Service and consent to data processing as outlined in our Privacy Policy.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
