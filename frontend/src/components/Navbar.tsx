"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  LogOut,
  Moon,
  Settings,
  Stethoscope,
  Sun,
  User,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";

export function Navbar() {
  const [mounted, setMounted] = useState(false);
  const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { currentUser, logout } = useAuth();
  const {
    availableLanguages,
    selectedLanguage,
    selectedLanguageLabel,
    setSelectedLanguage,
  } = useLanguage();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        languageMenuRef.current &&
        !languageMenuRef.current.contains(event.target as Node)
      ) {
        setIsLanguageMenuOpen(false);
      }

      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setIsProfileMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = async () => {
    await logout();
    setIsProfileMenuOpen(false);
    router.push("/");
  };

  const handleLanguageChange = async (language: string) => {
    await setSelectedLanguage(language);
    setIsLanguageMenuOpen(false);
  };

  return (
    <nav className="w-full h-20 flex items-center justify-between px-8 md:px-16 z-10">
      <div className="flex items-center gap-2">
        <Stethoscope className="w-8 h-8 text-primary" strokeWidth={2.5} />
        <Link href="/" className="text-xl font-bold tracking-tight text-primary">
          CareVista
        </Link>
      </div>

      <div className="flex items-center gap-4">
        {mounted && (
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            aria-label="Toggle Dark Mode"
          >
            {theme === "dark" ? (
              <Sun className="w-5 h-5 text-gray-300" />
            ) : (
              <Moon className="w-5 h-5 text-gray-600" />
            )}
          </button>
        )}

        {currentUser ? (
          <div className="hidden items-center gap-3 md:flex">
            <Link
              href="/consultation"
              className="rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700"
            >
              Consultation
            </Link>
            <Link
              href="/assisted-access"
              className="rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700"
            >
              Assisted Access
            </Link>
          </div>
        ) : null}

        <div className="relative" ref={languageMenuRef}>
          <button
            type="button"
            onClick={() => setIsLanguageMenuOpen((open) => !open)}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shadow-sm"
            aria-label="Select Language"
            aria-expanded={isLanguageMenuOpen}
          >
            {selectedLanguageLabel}
            <ChevronDown className="w-4 h-4 text-gray-500" />
          </button>

          {isLanguageMenuOpen ? (
            <div className="absolute right-0 mt-3 max-h-80 w-60 overflow-y-auto rounded-2xl border border-gray-200 bg-white py-2 shadow-xl dark:border-gray-700 dark:bg-slate-800">
              {availableLanguages.map((language) => (
                <button
                  key={language.code}
                  type="button"
                  onClick={() => void handleLanguageChange(language.code)}
                  className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 dark:hover:bg-slate-700 ${
                    selectedLanguage === language.code
                      ? "font-semibold text-primary"
                      : "text-gray-700 dark:text-gray-200"
                  }`}
                >
                  <span>{language.label}</span>
                  <span className="text-xs uppercase text-gray-400 dark:text-gray-500">
                    {language.code}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {currentUser ? (
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setIsProfileMenuOpen((open) => !open)}
              className="flex items-center justify-center w-10 h-10 rounded-full bg-primary text-white font-bold cursor-pointer hover:scale-105 transition-transform"
              aria-label="Profile"
              aria-expanded={isProfileMenuOpen}
            >
              {currentUser.email ? (
                currentUser.email.charAt(0).toUpperCase()
              ) : (
                <User className="w-5 h-5" />
              )}
            </button>

            {isProfileMenuOpen ? (
              <div className="absolute right-0 mt-3 w-56 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-slate-800">
                <div className="border-b border-gray-100 px-4 py-3 dark:border-gray-700">
                  <p className="text-sm font-semibold text-foreground">
                    {currentUser.displayName || "Patient"}
                  </p>
                  <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                    {currentUser.email}
                  </p>
                </div>

                <Link
                  href="/profile"
                  onClick={() => setIsProfileMenuOpen(false)}
                  className="flex items-center gap-3 px-4 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-slate-700"
                >
                  <Settings className="h-4 w-4" />
                  Settings
                </Link>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 px-4 py-3 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <LogOut className="h-4 w-4" />
                  Logout
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </nav>
  );
}
