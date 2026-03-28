"use client";

import { useEffect, useRef, useState } from "react";

type SpeechRecognitionResultEvent = Event & {
  results: SpeechRecognitionResultList;
};

type SpeechRecognitionErrorEvent = Event & {
  error: string;
};

type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

declare global {
  interface Window {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  }
}

const MAX_RECORDING_SECONDS = 60;

export function useVoiceInput(languageTag: string) {
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const timerRef = useRef<number | null>(null);
  const transcriptRef = useRef("");
  const [isSupported, setIsSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(MAX_RECORDING_SECONDS);

  useEffect(() => {
    const SpeechRecognitionConstructor =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionConstructor) {
      setIsSupported(false);
      return;
    }

    setIsSupported(true);
    const recognition = new SpeechRecognitionConstructor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = languageTag;

    recognition.onresult = (event) => {
      let nextTranscript = "";

      for (let index = 0; index < event.results.length; index += 1) {
        nextTranscript += event.results[index][0].transcript;
      }

      transcriptRef.current = nextTranscript.trim();
      setTranscript(transcriptRef.current);
    };

    recognition.onerror = (event) => {
      const nextError =
        event.error === "not-allowed"
          ? "Microphone access was blocked. Allow mic permission and try again."
          : event.error === "no-speech"
            ? "No speech was detected. Try speaking again."
            : event.error === "audio-capture"
              ? "No microphone was found for voice input."
              : event.error || "Voice input failed.";

      setError(nextError);
      setIsListening(false);

      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };

    recognition.onend = () => {
      setIsListening(false);

      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }

      setSecondsLeft(MAX_RECORDING_SECONDS);
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.stop();
      recognitionRef.current = null;

      if (timerRef.current) {
        window.clearInterval(timerRef.current);
      }
    };
  }, [languageTag]);

  const stopListening = () => {
    recognitionRef.current?.stop();
    setIsListening(false);
  };

  const startListening = () => {
    if (!recognitionRef.current) {
      setError("Voice input is not supported in this browser.");
      return;
    }

    transcriptRef.current = "";
    setTranscript("");
    setError(null);
    setSecondsLeft(MAX_RECORDING_SECONDS);
    recognitionRef.current.lang = languageTag;

    try {
      recognitionRef.current.start();
      setIsListening(true);
    } catch (error) {
      setIsListening(false);
      setError(
        error instanceof Error
          ? error.message
          : "Voice input could not start."
      );
      return;
    }

    timerRef.current = window.setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          if (timerRef.current) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }

          recognitionRef.current?.stop();
          return 0;
        }

        return current - 1;
      });
    }, 1000);
  };

  const resetTranscript = () => {
    transcriptRef.current = "";
    setTranscript("");
    setError(null);
    setSecondsLeft(MAX_RECORDING_SECONDS);
  };

  return {
    error,
    isListening,
    isSupported,
    resetTranscript,
    secondsLeft,
    startListening,
    stopListening,
    transcript,
  };
}
