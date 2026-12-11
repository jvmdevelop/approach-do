import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { deviceLanguage } from "../lib/nativeShell";
import { en } from "./locales/en";
import { kz } from "./locales/kz";
import { ru } from "./locales/ru";

export type Language = "ru" | "kz" | "en";
export type LanguagePreference = Language | "system";

export const languageOptions = [
  { code: "ru", label: "Русский" },
  { code: "kz", label: "Қазақша" },
  { code: "en", label: "English" },
] as const;

const STORAGE_KEY = "mydoc.language";

function isLanguage(value: unknown): value is Language {
  return value === "ru" || value === "kz" || value === "en";
}

export function systemLanguage(): Language {
  const browserLanguage = deviceLanguage.toLowerCase();
  if (browserLanguage.startsWith("kk") || browserLanguage.startsWith("kz")) return "kz";
  if (browserLanguage.startsWith("ru")) return "ru";
  return "en";
}

export function getLanguagePreference(): LanguagePreference {
  const saved = localStorage.getItem(STORAGE_KEY);
  return isLanguage(saved) ? saved : "system";
}

export function setLanguagePreference(preference: LanguagePreference) {
  if (preference === "system") localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, preference);
  void i18n.changeLanguage(preference === "system" ? systemLanguage() : preference);
}

function syncDocumentLanguage(language: string) {
  document.documentElement.lang = language === "kz" ? "kk" : language;
}

const preference = getLanguagePreference();

i18n.use(initReactI18next).init({
  resources: { ru: { translation: ru }, kz: { translation: kz }, en: { translation: en } },
  lng: preference === "system" ? systemLanguage() : preference,
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

i18n.on("languageChanged", syncDocumentLanguage);
syncDocumentLanguage(i18n.language);

window.addEventListener("languagechange", () => {
  if (getLanguagePreference() === "system") void i18n.changeLanguage(systemLanguage());
});

export default i18n;
