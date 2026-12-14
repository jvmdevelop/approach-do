import { request } from "./transport";
import type {
  AppointmentRequest,
  AuthResult,
  Availability,
  BookingServices,
  BookingStaff,
  Branch,
  CancelledAppointment,
  Clinic,
  ClinicId,
  CreatedAppointment,
  DoctorPatient,
  IssuedPassword,
  JournalRecord,
  Notification,
  Offer,
  Patient,
  Payment,
  PaymentCheck,
  ProtocolSection,
  RegisterRequest,
  RegisterResult,
  Role,
  Schedule,
  ChatMessage,
  ChatThread,
  Labs,
  Seeing,
  Service,
  SessionUser,
  StaffName,
  AccessEntry,
  AppStats,
  ClinicAuditEntry,
  Pulse,
  AiStatus,
  AiProtocol,
  AiText,
} from "./types";

function qs(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}

const clinicPath = (clinic: ClinicId) => `/api/public/${encodeURIComponent(clinic)}`;

export const api = {
  clinics: () => request<Clinic[]>("GET", "/api/clinics"),
  login: (clinic: ClinicId, role: Role, login: string, password: string) =>
    request<AuthResult>("POST", "/api/auth/login", { clinic, role, login, password }),
  requestCode: (clinic: ClinicId, role: Role, login: string) =>
    request<{ sent: boolean; demo_code?: string }>("POST", "/api/auth/code", { clinic, role, login }),
  verifyCode: (clinic: ClinicId, role: Role, login: string, code: string) =>
    request<AuthResult>("POST", "/api/auth/code/verify", { clinic, role, login, code }),
  showcase: () => request<{ role: Role; clinic: ClinicId; name: string }[]>("GET", "/api/auth/showcase"),
  showcaseLogin: (role: Role) => request<AuthResult>("POST", "/api/auth/showcase", { role }),
  register: (body: RegisterRequest) => request<RegisterResult>("POST", "/api/auth/register", body),
  logout: () => request<{ ok: boolean }>("POST", "/api/auth/logout"),
  me: () => request<SessionUser>("GET", "/api/auth/me"),

  branches: (clinic: ClinicId) => request<Branch[]>("GET", `${clinicPath(clinic)}/branches`),
  bookingServices: (clinic: ClinicId, branchId: number) =>
    request<BookingServices>("GET", `${clinicPath(clinic)}/booking/services${qs({ branch_id: branchId })}`),
  bookingStaff: (clinic: ClinicId, branchId: number, serviceIds: number[]) =>
    request<BookingStaff[]>(
      "GET",
      `${clinicPath(clinic)}/booking/staff${qs({ branch_id: branchId, service_ids: serviceIds.join(",") })}`,
    ),
  availability: (clinic: ClinicId, branchId: number, serviceIds: number[], staffId: number, date?: string) =>
    request<Availability>(
      "GET",
      `${clinicPath(clinic)}/booking/slots${qs({ branch_id: branchId, service_ids: serviceIds.join(","), staff_id: staffId, date })}`,
    ),

  services: (branchId: number) => request<Service[]>("GET", `/api/dir/services${qs({ branch_id: branchId })}`),
  staff: () => request<StaffName[]>("GET", "/api/dir/staff"),

  visits: () => request<JournalRecord[]>("GET", "/api/me/visits"),
  seeings: () => request<Seeing[]>("GET", "/api/me/seeings"),
  labs: () => request<Labs>("GET", "/api/me/labs"),
  chats: () => request<ChatThread[]>("GET", "/api/me/chats"),
  chat: (doctorId: number, after: number) => request<ChatMessage[]>("GET", `/api/me/chats/${doctorId}${qs({ after })}`),
  sendChat: (doctorId: number, text: string) => request<ChatMessage>("POST", `/api/me/chats/${doctorId}`, { text }),
  doctorChats: () => request<ChatThread[]>("GET", "/api/doctor/chats"),
  doctorChat: (patientId: number, after: number) =>
    request<ChatMessage[]>("GET", `/api/doctor/chats/${patientId}${qs({ after })}`),
  sendDoctorChat: (patientId: number, text: string) =>
    request<ChatMessage>("POST", `/api/doctor/chats/${patientId}`, { text }),
  deskChats: () => request<ChatThread[]>("GET", "/api/manager/chats"),
  deskChat: (patientId: number, after: number) =>
    request<ChatMessage[]>("GET", `/api/manager/chats/${patientId}${qs({ after })}`),
  sendDeskChat: (patientId: number, text: string) =>
    request<ChatMessage>("POST", `/api/manager/chats/${patientId}`, { text }),
  access: () => request<AccessEntry[]>("GET", "/api/me/access"),
  payments: () => request<Payment[]>("GET", "/api/me/payments"),
  checks: () => request<PaymentCheck[]>("GET", "/api/me/checks"),
  book: (body: AppointmentRequest) => request<CreatedAppointment>("POST", "/api/me/appointments", body),
  confirm: (id: number) => request<{ ok: boolean }>("POST", `/api/me/appointments/${id}/confirm`),
  move: (id: number, day: string, timeFrom: string) =>
    request<{ id: number }>("POST", `/api/me/appointments/${id}/move`, { day, time_from: timeFrom }),
  wait: (id: number) => request<{ ok: boolean }>("POST", `/api/me/appointments/${id}/wait`),
  stopWaiting: (id: number) => request<{ ok: boolean }>("DELETE", `/api/me/appointments/${id}/wait`),
  offers: () => request<Offer[]>("GET", "/api/me/offers"),
  acceptOffer: (id: number, recordId: number) =>
    request<CreatedAppointment>("POST", `/api/me/offers/${id}/accept`, { record_id: recordId }),
  cancel: (id: number) => request<CancelledAppointment>("DELETE", `/api/me/appointments/${id}`),

  notifications: () => request<Notification[]>("GET", "/api/notifications"),
  pulse: (day: string, branchId?: number) =>
    request<Pulse>("GET", `/api/manager/pulse${qs({ day, branch_id: branchId })}`),
  appStats: () => request<AppStats>("GET", "/api/manager/app"),
  clinicAudit: () => request<ClinicAuditEntry[]>("GET", "/api/manager/audit"),
  doctorPatients: () => request<DoctorPatient[]>("GET", "/api/doctor/patients"),
  schedule: (day: string) => request<Schedule>("GET", `/api/doctor/schedule${qs({ day })}`),
  patient: (id: number) => request<Patient>("GET", `/api/doctor/patients/${id}`),
  patientVisits: (id: number) => request<JournalRecord[]>("GET", `/api/doctor/patients/${id}/visits`),
  patientSeeings: (id: number) => request<Seeing[]>("GET", `/api/doctor/patients/${id}/seeings`),
  patientLabs: (id: number) => request<Labs>("GET", `/api/doctor/patients/${id}/labs`),
  issuePassword: (patientId: number) => request<IssuedPassword>("POST", `/api/doctor/patients/${patientId}/password`),
  createProtocol: (patientId: number, sections: ProtocolSection[]) =>
    request<Seeing>("POST", `/api/doctor/patients/${patientId}/protocols`, { sections }),
  updateProtocol: (id: number, sections: ProtocolSection[]) =>
    request<Seeing>("POST", `/api/doctor/protocols/${id}`, { sections }),

  aiStatus: () => request<AiStatus>("GET", "/api/ai/status"),
  aiProtocol: (text: string, fields: string[]) => request<AiProtocol>("POST", "/api/ai/protocol", { text, fields }),
  aiBrief: (patientId: number) => request<AiText>("GET", `/api/ai/patients/${patientId}/brief`),
  aiPulse: (day: string, branchId?: number) =>
    request<AiText>("GET", `/api/ai/pulse${qs({ day, branch_id: branchId })}`),
};
