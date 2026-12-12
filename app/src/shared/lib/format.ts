const TIME_ZONE = "Asia/Almaty";
const ALMATY_OFFSET = 5 * 3600;
const DAY = 86400;

function locale(language: string) {
  return language === "kz" ? "kk-KZ" : language === "en" ? "en-GB" : "ru-RU";
}

export function absoluteTime(day: number, time: number) {
  return time < DAY * 2 ? day + time : time;
}

export function formatTime(ts: number, language: string) {
  return new Intl.DateTimeFormat(locale(language), { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(
    ts * 1000,
  );
}

export function formatFullDate(ts: number, language: string) {
  return new Intl.DateTimeFormat(locale(language), {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts * 1000));
}

export function formatDate(ts: number, language: string, withWeekday = true) {
  return new Intl.DateTimeFormat(locale(language), {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    ...(withWeekday ? { weekday: "short" } : {}),
  }).format(ts * 1000);
}

export function formatIsoDate(
  iso: string,
  language: string,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", weekday: "short" },
) {
  const date = Date.parse(`${iso.replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, "$3-$2-$1")}T12:00:00+05:00`);
  return Number.isNaN(date)
    ? iso
    : new Intl.DateTimeFormat(locale(language), { timeZone: TIME_ZONE, ...options }).format(date);
}

export function formatMoney(value: number | string, language: string) {
  return `${new Intl.NumberFormat(locale(language), { maximumFractionDigits: 0 }).format(Number(value))} ₸`;
}

export function almatyToday() {
  return Math.floor((Date.now() / 1000 + ALMATY_OFFSET) / DAY) * DAY - ALMATY_OFFSET;
}

export function isoDay(ts: number) {
  return new Date((ts + ALMATY_OFFSET) * 1000).toISOString().slice(0, 10);
}

export function maskIin(iin: string | null) {
  return iin && iin.length === 12 ? `${iin.slice(0, 2)}••••••••${iin.slice(-2)}` : "-";
}

export function phoneDigits(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("8")) return `7${digits.slice(1)}`;
  if (digits.length === 10 && !value.trim().startsWith("+")) return `7${digits}`;
  return digits;
}

export function isValidKzPhone(value: string) {
  return /^7\d{10}$/.test(phoneDigits(value));
}

export function formatPhoneInput(value: string) {
  const raw = value.replace(/\D/g, "");
  if (!raw) return "";
  const local = raw.length === 10 && !value.trim().startsWith("+");
  const digits = (local ? raw : raw.replace(/^[78]/, "")).slice(0, 10);
  const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)].filter(Boolean);
  return ["+7", ...parts].join(" ");
}

export function initials(fullname: string) {
  return fullname
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function shortName(fullname: string) {
  const [last, ...rest] = fullname.split(/\s+/).filter(Boolean);
  return [last, rest.map((part) => `${part[0]}.`).join(" ")].filter(Boolean).join(" ");
}

export function firstName(fio: string) {
  const parts = fio.split(/\s+/).filter(Boolean);
  return parts[1] ?? parts[0] ?? "";
}

export function relativeDay(ts: number, language: string) {
  const locale = language === "kz" ? "kk-KZ" : language === "en" ? "en-GB" : "ru-RU";
  const days = Math.round((ts - almatyToday()) / DAY);
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day");
}
