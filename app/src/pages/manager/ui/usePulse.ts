import { api } from "../../../shared/api/gateway";
import { isoDay } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { useActiveSession } from "../../../entities/session/model/session";

export type Filters = {
  day: number;
  onDayChange: (day: number) => void;
  branchId: number | undefined;
  onBranchChange: (branchId: number | undefined) => void;
};

export function usePulse(day: number, branchId: number | undefined) {
  const { session } = useActiveSession();
  const iso = isoDay(day);
  return useResource(`${session.clinic.id}:pulse:${iso}:${branchId ?? "all"}`, () => api.pulse(iso, branchId));
}

export function loadPercent(booked: number, shift: number) {
  return shift > 0 ? Math.min(100, Math.round((booked / shift) * 100)) : 0;
}

export function dayFromIso(iso: string) {
  return Date.parse(`${iso}T00:00:00+05:00`) / 1000;
}
