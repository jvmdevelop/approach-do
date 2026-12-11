export type IinInfo = { dob: string; sex: 0 | 1 };
export type IinProblem = "iinLength" | "iinDate" | "iinChecksum";

const CENTURY: Record<string, [number, 0 | 1]> = {
  "3": [1900, 1],
  "4": [1900, 0],
  "5": [2000, 1],
  "6": [2000, 0],
};
const FOREIGNER = "0";

function realDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function today() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function birthDate(iin: string, century: number) {
  const dob = realDate(century + Number(iin.slice(0, 2)), Number(iin.slice(2, 4)), Number(iin.slice(4, 6)));
  return dob && dob <= today() ? dob : null;
}

function checksumMatches(iin: string) {
  const digits = Array.from(iin, Number);
  const control = (shift: number) =>
    digits.slice(0, 11).reduce((sum, digit, i) => sum + digit * (((i + shift) % 11) + 1), 0) % 11;
  const first = control(0);
  return (first === 10 ? control(2) : first) === digits[11];
}

export function iinProblem(iin: string): IinProblem | null {
  if (!/^\d{12}$/.test(iin)) return "iinLength";
  const century = CENTURY[iin[6]];
  const dated =
    iin[6] === FOREIGNER ? birthDate(iin, 1900) || birthDate(iin, 2000) : century && birthDate(iin, century[0]);
  if (!dated) return "iinDate";
  return checksumMatches(iin) ? null : "iinChecksum";
}

export function parseIin(iin: string): IinInfo | null {
  const century = CENTURY[iin[6]];
  if (!century || iinProblem(iin)) return null;
  return { dob: birthDate(iin, century[0])!, sex: century[1] };
}

export function dobMatchesIin(iin: string, dob: string) {
  const [year, month, day] = dob.split("-").map(Number);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || !realDate(year, month, day) || dob > today()) return false;
  const info = parseIin(iin);
  return info ? info.dob === dob : dob.slice(2).replace(/-/g, "") === iin.slice(0, 6);
}
