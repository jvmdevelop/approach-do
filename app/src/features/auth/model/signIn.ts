import { api } from "../../../shared/api/gateway";
import type { AuthResult, Clinic, Role } from "../../../shared/api/types";
import { phoneDigits } from "../../../shared/lib/format";

export type Credentials = { role: Role; clinic: Clinic; identifier: string; password: string };

export function signIn({ role, clinic, identifier, password }: Credentials): Promise<AuthResult> {
  return api.login(clinic.id, role, role === "patient" ? phoneDigits(identifier) : identifier.trim(), password);
}

export function loginOf(role: Role, identifier: string) {
  return role === "patient" ? phoneDigits(identifier) : identifier.trim();
}
