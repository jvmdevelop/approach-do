import { useMemo } from "react";
import { myDoc } from "../../../shared/api/mydoc";
import type { ClinicId } from "../../../shared/api/types";
import { useResource } from "../../../shared/lib/useResource";

export function useBranches(clinic: ClinicId) {
  return useResource(`${clinic}:branches`, () => myDoc.branches(clinic));
}

export function useServiceNames(clinic: ClinicId, branchId: number | null) {
  const services = useResource(branchId ? `${clinic}:services:${branchId}` : null, () => myDoc.services(clinic, branchId!));
  return useMemo(() => new Map((services.data ?? []).map((service) => [service.id, service.name])), [services.data]);
}

export function useStaffNames(clinic: ClinicId) {
  const users = useResource(`${clinic}:users`, () => myDoc.users(clinic));
  return useMemo(() => new Map((users.data ?? []).map((user) => [user.id, user.fullname])), [users.data]);
}

export function usePatient(clinic: ClinicId, id: number | null) {
  return useResource(id ? `${clinic}:patient:${id}` : null, () => myDoc.patient(clinic, id!));
}
