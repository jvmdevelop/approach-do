export type IinInfo = { dob: string; sex: 0 | 1 };

const CENTURY: Record<string, [number, 0 | 1]> = {
  "1": [1800, 1],
  "2": [1800, 0],
  "3": [1900, 1],
  "4": [1900, 0],
  "5": [2000, 1],
  "6": [2000, 0],
};

export function parseIin(iin: string): IinInfo | null {
  if (!/^\d{12}$/.test(iin)) return null;
  const century = CENTURY[iin[6]];
  if (!century) return null;
  const year = century[0] + Number(iin.slice(0, 2));
  const month = Number(iin.slice(2, 4));
  const day = Number(iin.slice(4, 6));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { dob: date.toISOString().slice(0, 10), sex: century[1] };
}
