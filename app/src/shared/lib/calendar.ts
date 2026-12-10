const OFFSET = 5 * 3600;
const DAY = 86400;

export function locale(language: string) {
  return language === "kz" ? "kk-KZ" : language === "en" ? "en-GB" : "ru-RU";
}

function parts(ts: number) {
  const date = new Date((ts + OFFSET) * 1000);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate(), weekday: date.getUTCDay() };
}

function dayStart(year: number, month: number, day: number) {
  return Date.UTC(year, month, day) / 1000 - OFFSET;
}

function weekStart(ts: number) {
  return ts - ((parts(ts).weekday + 6) % 7) * DAY;
}

export function weekDays(ts: number) {
  const start = weekStart(ts);
  return Array.from({ length: 7 }, (_, i) => start + i * DAY);
}

export function isWeekend(ts: number) {
  const { weekday } = parts(ts);
  return weekday === 0 || weekday === 6;
}

export function dayOfMonth(ts: number) {
  return parts(ts).day;
}

export function monthOf(ts: number) {
  const { year, month } = parts(ts);
  return { year, month };
}

export function monthGrid(year: number, month: number) {
  const first = dayStart(year, month, 1);
  const start = weekStart(first);
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Math.ceil(((first - start) / DAY + daysInMonth) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => start + i * DAY);
}

export function monthTitle(year: number, month: number, language: string) {
  const text = new Intl.DateTimeFormat(locale(language), { timeZone: "UTC", month: "long", year: "numeric" }).format(
    Date.UTC(year, month, 15),
  );
  return (text.charAt(0).toUpperCase() + text.slice(1)).replace(/\s?г\.$/, "");
}

export function weekdayShort(ts: number, language: string) {
  return new Intl.DateTimeFormat(locale(language), { timeZone: "Asia/Almaty", weekday: "short" })
    .format(ts * 1000)
    .replace(".", "");
}

export function weekdayLabels(language: string) {
  return weekDays(dayStart(2024, 0, 1)).map((ts) => weekdayShort(ts, language));
}

export function durationLabel(seconds: number, language: string) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  const h = language === "en" ? "h" : language === "kz" ? "сағ" : "ч";
  const m = language === "en" ? "min" : "мин";
  return [hours ? `${hours} ${h}` : "", minutes ? `${minutes} ${m}` : ""].filter(Boolean).join(" ") || `0 ${m}`;
}

export { DAY };
