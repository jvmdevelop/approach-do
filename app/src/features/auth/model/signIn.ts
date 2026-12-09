import { myDoc } from "../../../shared/api/mydoc";
import type { Clinic } from "../../../shared/api/types";
import { phoneDigits } from "../../../shared/lib/format";
import type { Role, Session } from "../../../entities/session/model/session";

export class SignInError extends Error {
  constructor(readonly code: "patientNotFound" | "noOnlineAccess" | "doctorNotFound") {
    super(code);
  }
}

export type Credentials = { role: Role; clinic: Clinic; identifier: string; password: string };

export async function signIn({ role, clinic, identifier }: Credentials): Promise<Session> {
  if (role === "patient") {
    const phone = phoneDigits(identifier);
    const patients = await myDoc.findPatients(clinic.id, { phone });
    const matches = patients.filter((patient) => phoneDigits(patient.phone ?? "").endsWith(phone.slice(-10)));
    if (matches.length === 0) throw new SignInError("patientNotFound");
    const patient = matches.find((item) => item.online_access === 1);
    if (!patient) throw new SignInError("noOnlineAccess");
    return { role, clinic, personId: patient.id, name: patient.fio, branchId: patient.branch_id ?? null };
  }
  const login = identifier.trim();
  const users = await myDoc.users(clinic.id, { username: login });
  const user = users.find((item) => item.username.toLowerCase() === login.toLowerCase());
  if (!user) throw new SignInError("doctorNotFound");
  return { role, clinic, personId: user.id, name: user.fullname, branchId: null };
}
