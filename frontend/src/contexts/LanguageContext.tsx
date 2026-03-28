"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getPreference, setPreference } from "@/lib/indexedDb";
import {
  buildLanguageOptions,
  getDefaultLanguageCode,
  getLanguageLabel,
  type LanguageOption,
} from "@/lib/language";

type LanguageContextType = {
  availableLanguages: LanguageOption[];
  selectedLanguage: string;
  selectedLanguageLabel: string;
  setSelectedLanguage: (language: string) => Promise<void>;
};

const LANGUAGE_PREFERENCE_KEY = "preferred-language";

const LanguageContext = createContext<LanguageContextType>({
  availableLanguages: [],
  selectedLanguage: getDefaultLanguageCode(),
  selectedLanguageLabel: "English",
  setSelectedLanguage: async () => {},
});

export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [availableLanguages, setAvailableLanguages] = useState<LanguageOption[]>(
    () => buildLanguageOptions()
  );
  const [selectedLanguage, setSelectedLanguageState] = useState(
    getDefaultLanguageCode()
  );

  useEffect(() => {
    setAvailableLanguages(buildLanguageOptions());

    const handleVoicesChanged = () => {
      setAvailableLanguages(buildLanguageOptions());
    };

    if ("speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", handleVoicesChanged);
    }

    return () => {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.removeEventListener(
          "voiceschanged",
          handleVoicesChanged
        );
      }
    };
  }, []);

  useEffect(() => {
    let isActive = true;

    const loadStoredLanguage = async () => {
      const storedLanguage = await getPreference<string>(LANGUAGE_PREFERENCE_KEY);

      if (isActive && storedLanguage) {
        setSelectedLanguageState(storedLanguage);
      }
    };

    void loadStoredLanguage();

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    const matchingOption = availableLanguages.find(
      (option) => option.code === selectedLanguage
    );

    document.documentElement.lang =
      matchingOption?.bcp47Tag || selectedLanguage || getDefaultLanguageCode();
  }, [availableLanguages, selectedLanguage]);

  const setSelectedLanguage = async (language: string) => {
    setSelectedLanguageState(language);
    await setPreference(LANGUAGE_PREFERENCE_KEY, language);
  };

  const selectedLanguageLabel = useMemo(
    () => getLanguageLabel(selectedLanguage, availableLanguages),
    [availableLanguages, selectedLanguage]
  );

  return (
    <LanguageContext.Provider
      value={{
        availableLanguages,
        selectedLanguage,
        selectedLanguageLabel,
        setSelectedLanguage,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}
