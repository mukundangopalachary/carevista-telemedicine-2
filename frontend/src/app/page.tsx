import Link from "next/link";
import { Phone, UserRound, Stethoscope, Building2, ArrowDown } from "lucide-react";
import { Navbar } from "@/components/Navbar";

export default function Home() {
  return (
    <div className="bg-background bg-grid-pattern relative overflow-hidden font-sans flex flex-col transition-colors duration-300">
      <Navbar />

      {/* Hero Section */}
      <main className="min-h-[calc(100vh-80px)] flex flex-col md:flex-row items-center justify-between px-8 md:px-24 z-10 relative">
        {/* Left Column: Text */}
        <div className="max-w-2xl flex flex-col items-start gap-6 mt-12 md:mt-0 px-8">
          <div className="flex items-center gap-2 px-4 py-2 bg-teal-50 dark:bg-teal-950/40 border border-teal-100 dark:border-teal-800 rounded-full shadow-sm text-sm font-semibold text-primary">
            <span className="text-orange-400">🔒</span>
            Secure &amp; Confidential
          </div>

          <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-[1.1]">
            <span className="text-foreground block">Healthcare</span>
            <span className="text-foreground block">accessible</span>
            <span className="text-primary block">anytime,</span>
            <span className="text-primary block">anywhere.</span>
          </h1>

          <p className="text-lg text-gray-600 dark:text-gray-400 max-w-lg mt-4 leading-relaxed font-medium">
            Connect with certified doctors instantly. Record symptoms in your
            language, share securely, and get care when you need it.
          </p>
        </div>

        {/* Right Column: Floating Card */}
        <div className="mt-16 md:mt-0 relative flex justify-center w-full md:w-[450px]">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.1)] dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.4)] w-full max-w-[380px] border border-gray-100 dark:border-gray-700 relative right-12 md:right-24 z-20">
            <div className="flex items-center gap-3 pb-5 border-b border-gray-100 dark:border-gray-700">
              <div className="w-10 h-10 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center">
                <Phone className="w-5 h-5 text-pink-500" />
              </div>
              <span className="font-bold text-slate-800 dark:text-slate-100 text-lg">
                Telemedicine
              </span>
            </div>

            <div className="flex items-center justify-between pt-5">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center overflow-hidden border border-blue-100 dark:border-blue-800">
                  <div className="w-8 h-8 rounded-full bg-amber-200 dark:bg-amber-400 relative top-2" />
                </div>

                <div className="flex flex-col">
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    Dr. Priya Sharma
                  </span>
                  <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    General Physician • <br />
                    <span className="text-gray-400 dark:text-gray-500 font-medium">Available Now</span>
                  </span>
                </div>
              </div>

              <button className="bg-primary hover:bg-teal-700 text-white font-medium px-5 py-2.5 rounded-lg transition-colors shadow-sm">
                Call
              </button>
            </div>
          </div>
        </div>

        {/* Scroll Indicator */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 animate-bounce">
          <span className="text-xs text-gray-400 dark:text-gray-500 font-medium">Get Started</span>
          <ArrowDown className="w-5 h-5 text-gray-400 dark:text-gray-500" />
        </div>
      </main>

      {/* Login Options Section */}
      <section id="get-started" className="min-h-screen flex flex-col items-center justify-center px-8 md:px-24 py-24 z-10">
        <div className="text-center mb-16">
          <h2 className="text-4xl md:text-5xl font-extrabold tracking-tight text-foreground">
            How would you like to <span className="text-primary">get started?</span>
          </h2>
          <p className="mt-4 text-lg text-gray-500 dark:text-gray-400 max-w-2xl mx-auto">
            Choose your role to access the platform. Each path is tailored to your needs with the appropriate verification process.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-6xl w-full">
          {/* Patient Card */}
          <Link
            href="/auth/patient"
            className="group bg-white dark:bg-slate-800 rounded-3xl p-8 border border-gray-100 dark:border-gray-700 shadow-sm hover:shadow-2xl hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center"
          >
            <div className="w-20 h-20 rounded-2xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300">
              <UserRound className="w-10 h-10 text-blue-500" />
            </div>
            <h3 className="text-2xl font-bold text-foreground mb-2">Patient</h3>
            <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed mb-6">
              Sign in instantly with your Google account. Record symptoms, book consultations, and access your medical records securely.
            </p>
            <div className="mt-auto flex items-center gap-2 px-4 py-2 rounded-full bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 text-xs font-semibold">
              <svg className="w-4 h-4" viewBox="0 0 24 24"><path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
              Sign in with Google
            </div>
          </Link>

          {/* Doctor Card */}
          <Link
            href="/auth/doctor"
            className="group bg-white dark:bg-slate-800 rounded-3xl p-8 border border-gray-100 dark:border-gray-700 shadow-sm hover:shadow-2xl hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center"
          >
            <div className="w-20 h-20 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300">
              <Stethoscope className="w-10 h-10 text-emerald-500" />
            </div>
            <h3 className="text-2xl font-bold text-foreground mb-2">Doctor</h3>
            <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed mb-6">
              Verified access through the Indian Medical Registry. Provide your full name and registration number for validation.
            </p>
            <div className="mt-auto flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
              🏥 IMR Verified Login
            </div>
          </Link>

          {/* Assisted Access Card (PHC/NGO) */}
          <Link
            href="/auth/institution"
            className="group bg-white dark:bg-slate-800 rounded-3xl p-8 border border-gray-100 dark:border-gray-700 shadow-sm hover:shadow-2xl hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center"
          >
            <div className="w-20 h-20 rounded-2xl bg-purple-50 dark:bg-purple-900/30 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300">
              <Building2 className="w-10 h-10 text-purple-500" />
            </div>
            <h3 className="text-2xl font-bold text-foreground mb-2">Assisted Access</h3>
            <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed mb-6">
              For PHCs and NGOs. Register your institution with official documents, then onboard health workers under your verification.
            </p>
            <div className="mt-auto flex items-center gap-2 px-4 py-2 rounded-full bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 text-xs font-semibold">
              🏛️ Institutional Verification
            </div>
          </Link>
        </div>
      </section>
    </div>
  );
}
