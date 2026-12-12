export type DictationKey =
  | "complaints"
  | "anamnesis"
  | "exam"
  | "diagnosis"
  | "recommendations"
  | "followUp"
  | "description"
  | "conclusion"
  | "noteText";

const KZ = "а-яёәғқңөұүһі";

const MARKERS: Partial<Record<DictationKey, string[]>> = {
  complaints: [
    "жалоб[а-яё]*(?: на)?",
    "жалуется(?: на)?",
    "беспоко[а-яё]*",
    `шағым[${KZ}]*`,
    "complain[a-z]*(?: of| about)?",
  ],
  anamnesis: ["анамнез[а-яё]*", `анамнез[${KZ}]*`, "history"],
  exam: ["объективно", "при осмотре", "осмотр", `тексеру[${KZ}]*`, "examination", "on exam"],
  diagnosis: ["диагноз[а-яё]*", "ds", "diagnos[a-z]*"],
  recommendations: [
    "рекомендац[а-яё]*",
    "рекомендую",
    "назнача[а-яё]*",
    "назначен[а-яё]*",
    "лечение",
    `ұсыныс[${KZ}]*`,
    "recommend[a-z]*",
    "prescri[a-z]*",
  ],
  followUp: ["повторн[а-яё]* (?:при[её]м|явк[а-яё]*|осмотр|визит)", "явка", `қайта қабылда[${KZ}]*`, "follow[- ]?up"],
  description: ["описание", `сипаттама[${KZ}]*`, "description"],
  conclusion: ["заключение", `қорытынды[${KZ}]*`, "conclusion"],
};

const NUMBERS: Record<string, number> = {
  один: 1,
  одну: 1,
  одна: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  десять: 10,
  бір: 1,
  екі: 2,
  үш: 3,
  төрт: 4,
  бес: 5,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  six: 6,
};

const pad = (value: number) => String(value).padStart(2, "0");
const dotted = (date: Date) => `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;

export function followUpFrom(text: string, now = new Date()): string | null {
  const exact = text.match(/(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/);
  if (exact) {
    const year = exact[3] ? Number(exact[3].length === 2 ? `20${exact[3]}` : exact[3]) : now.getFullYear();
    const date = new Date(year, Number(exact[2]) - 1, Number(exact[1]));
    if (!exact[3] && date < now) date.setFullYear(year + 1);
    return Number.isNaN(date.getTime()) ? null : dotted(date);
  }
  const relative = text
    .toLowerCase()
    .match(
      /(\d+|[a-zа-яёәғқңөұүһі]+)?\s*(дн[а-яё]*|день|недел[а-яё]*|месяц[а-яё]*|күн[а-яё]*|апта[а-яё]*|ай[а-яё]*|days?|weeks?|months?)/,
    );
  if (!relative) return null;
  const count = relative[1] ? Number(relative[1]) || NUMBERS[relative[1]] || 1 : 1;
  const unit = relative[2];
  const date = new Date(now);
  if (/^(дн|день|күн|day)/.test(unit)) date.setDate(date.getDate() + count);
  else if (/^(недел|апта|week)/.test(unit)) date.setDate(date.getDate() + count * 7);
  else date.setMonth(date.getMonth() + count);
  return dotted(date);
}

function tidy(text: string) {
  const value = text.replace(/^[\s:,.;—–-]+/, "").replace(/[\s,;—–-]+$/, "");
  return value ? value[0].toUpperCase() + value.slice(1) : "";
}

export function splitDictation(text: string, keys: readonly DictationKey[], now = new Date()) {
  const result: Partial<Record<DictationKey, string>> = {};
  const marks: { start: number; end: number; key: DictationKey }[] = [];
  for (const key of keys) {
    for (const pattern of MARKERS[key] ?? []) {
      const regex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}])`, "giu");
      for (const match of text.matchAll(regex)) {
        marks.push({ start: match.index, end: match.index + match[0].length, key });
      }
    }
  }
  marks.sort((a, b) => a.start - b.start || b.end - a.end);
  const chosen = marks.filter((mark, i) => !marks.slice(0, i).some((prev) => mark.start < prev.end));

  const put = (key: DictationKey, value: string) => {
    const clean = tidy(value);
    if (clean) result[key] = result[key] ? `${result[key]} ${clean}` : clean;
  };

  put(keys[0], text.slice(0, chosen[0]?.start ?? text.length));
  const followUps: string[] = [];
  chosen.forEach((mark, i) => {
    const segment = text.slice(mark.end, chosen[i + 1]?.start ?? text.length);
    if (mark.key !== "followUp") put(mark.key, segment);
    else if (followUpFrom(segment, now)) result.followUp = followUpFrom(segment, now) ?? undefined;
    else followUps.push(text.slice(mark.start, chosen[i + 1]?.start ?? text.length));
  });
  if (keys.includes("recommendations")) followUps.forEach((note) => put("recommendations", note));
  return result;
}
