export type LanguageOption = {
  code: string;
  label: string;
  bcp47Tag: string;
};

const DEFAULT_LANGUAGE_CODE = "en";

const CAREVISTA_LANGUAGE_REGISTRY: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  ta: "ta-IN",
  te: "te-IN",
};

const STT_LANGUAGE_REGISTRY: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  ta: "ta-IN",
};

function createDisplayName(code: string) {
  try {
    const displayNames = new Intl.DisplayNames(["en"], { type: "language" });
    return displayNames.of(code) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

function createOption(code: string): LanguageOption {
  return {
    code,
    label: createDisplayName(code),
    bcp47Tag: CAREVISTA_LANGUAGE_REGISTRY[code] || `${code}-${code.toUpperCase()}`,
  };
}

function normalizeCode(input: string) {
  return input.toLowerCase().split("-")[0];
}

export function getDefaultLanguageCode() {
  return DEFAULT_LANGUAGE_CODE;
}

export function getSpeechRecognitionLanguageTag(code: string) {
  return STT_LANGUAGE_REGISTRY[code] || CAREVISTA_LANGUAGE_REGISTRY.en;
}

export function buildLanguageOptions(): LanguageOption[] {
  const codes = new Set<string>(Object.keys(CAREVISTA_LANGUAGE_REGISTRY));

  if (typeof navigator !== "undefined") {
    navigator.languages
      .map(normalizeCode)
      .filter(Boolean)
      .forEach((code) => codes.add(code));
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis
      .getVoices()
      .map((voice) => normalizeCode(voice.lang))
      .filter(Boolean)
      .forEach((code) => codes.add(code));
  }

  return Array.from(codes)
    .map(createOption)
    .sort((left, right) => {
      if (left.code === DEFAULT_LANGUAGE_CODE) {
        return -1;
      }

      if (right.code === DEFAULT_LANGUAGE_CODE) {
        return 1;
      }

      return left.label.localeCompare(right.label);
    });
}

export function getLanguageLabel(
  code: string,
  options: LanguageOption[]
): string {
  return options.find((option) => option.code === code)?.label || createDisplayName(code);
}
