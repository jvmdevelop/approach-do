import { useMemo } from "react";
import { api } from "../../../shared/api/gateway";
import type { ClinicId } from "../../../shared/api/types";
import { useResource } from "../../../shared/lib/useResource";

export function useBranches(clinic: ClinicId) {
  return useResource(`${clinic}:branches`, () => api.branches(clinic));
}

export function useServiceNames(clinic: ClinicId, branchId: number | null) {
  const services = useResource(branchId ? `${clinic}:services:${branchId}` : null, () => api.services(branchId!));
  return useMemo(() => new Map((services.data ?? []).map((service) => [service.id, service.name])), [services.data]);
}

export function useStaff(clinic: ClinicId) {
  const staff = useResource(`${clinic}:staff`, api.staff);
  return useMemo(() => new Map((staff.data ?? []).map((user) => [user.id, user])), [staff.data]);
}

export function useStaffNames(clinic: ClinicId) {
  const staff = useStaff(clinic);
  return useMemo(() => new Map([...staff].map(([id, user]) => [id, user.fullname])), [staff]);
}

export function usePatient(clinic: ClinicId, id: number | null) {
  return useResource(id ? `${clinic}:patient:${id}` : null, () => api.patient(id!));
}
