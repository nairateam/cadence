"use client";

import { useEffect, useState } from "react";
import { getDeviceVoiceUri } from "./prefs";

export const hasDeviceVoice = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function englishVoices() {
  if (!hasDeviceVoice()) return [];
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith("en"))
    .sort((a, b) => Number(b.default) - Number(a.default) || a.name.localeCompare(b.name));
}

/** The saved voice, else the system default English voice, else any English voice. */
export function pickDeviceVoice() {
  const voices = englishVoices();
  const uri = getDeviceVoiceUri();
  return voices.find((v) => v.voiceURI === uri) ?? voices.find((v) => v.default) ?? voices[0] ?? null;
}

/** Voices load asynchronously on most browsers. */
export function useEnglishVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!hasDeviceVoice()) return;
    const update = () => setVoices(englishVoices());
    const first = setTimeout(update, 0);
    speechSynthesis.addEventListener("voiceschanged", update);
    return () => {
      clearTimeout(first);
      speechSynthesis.removeEventListener("voiceschanged", update);
    };
  }, []);
  return voices;
}
