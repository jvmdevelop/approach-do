import { command } from "./transport";
import {
  ApiFailure,
  type AppointmentRequest, type Availability, type BookingServices, type BookingStaff, type Branch,
  type CancelledAppointment, type Clinic, type ClinicId, type Country, type CreatedAppointment,
  type Envelope, type JournalRecord, type Mutation, type Patient, type PatientSource, type Payment,
  type PaymentCheck, type Query, type Resource, type Seeing, type Service, type User, type WorkTime,
} from "./types";

function toQuery(query: Query): Record<string, string> {
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined && value !== "").map(([key, value]) => [key, String(value)]));
}

function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.IsSuccess || envelope.Data === null) throw new ApiFailure(envelope.Error ?? "MyDoc", envelope.Error);
  return envelope.Data;
}

async function list<T>(clinic: ClinicId, resource: Resource, query: Query = {}): Promise<T> {
  return unwrap(await command<Envelope<T>>("my_doc_list", { clinic, resource, query: toQuery(query) }));
}

async function mutate<T>(clinic: ClinicId, action: Mutation, body: object): Promise<T> {
  return unwrap(await command<Envelope<T>>("my_doc_mutate", { clinic, action, body }));
}

export const myDoc = {
  clinics: () => command<Clinic[]>("my_doc_clinics"),

  branches: (clinic: ClinicId) => list<Branch[]>(clinic, "branches", { limit: 100 }),

  findPatients: (clinic: ClinicId, filter: { phone?: string; iin?: string; id?: number }) =>
    list<Patient[]>(clinic, "patients", { ...filter, limit: 20 }),

  patient: async (clinic: ClinicId, id: number) => (await list<Patient[]>(clinic, "patients", { id, limit: 1 }))[0] ?? null,

  users: (clinic: ClinicId, filter: { username?: string; branch_id?: number } = {}) =>
    list<User[]>(clinic, "users", { ...filter, limit: 100 }),

  services: (clinic: ClinicId, branchId: number) => list<Service[]>(clinic, "services", { branch_id: branchId, limit: 100 }),

  patientSources: (clinic: ClinicId) => list<PatientSource[]>(clinic, "patientsources", { limit: 100 }),

  countries: (clinic: ClinicId, code: string) => list<Country[]>(clinic, "countries", { code, limit: 1 }),

  bookingServices: (clinic: ClinicId, branchId: number) => list<BookingServices>(clinic, "bookingservices", { branch_id: branchId }),

  bookingStaff: (clinic: ClinicId, branchId: number, serviceIds: number[]) =>
    list<BookingStaff[]>(clinic, "bookingstaff", { branch_id: branchId, service_ids: serviceIds.join(",") }),

  availability: (clinic: ClinicId, branchId: number, serviceIds: number[], staffId: number, date?: string) =>
    list<Availability>(clinic, "bookingavailability", { branch_id: branchId, service_ids: serviceIds.join(","), staff_id: staffId, datetime: date }),

  journal: (clinic: ClinicId, filter: { patient_id?: number; master_id?: number; day?: string; branch_id?: number; rec_status?: number }) =>
    list<JournalRecord[]>(clinic, "journal", { ...filter, limit: 100 }),

  seeings: (clinic: ClinicId, filter: { patient_id?: number; user_id?: number }) =>
    list<Seeing[]>(clinic, "patient-seeing", { ...filter, limit: 50 }),

  payments: (clinic: ClinicId, patientId: number) => list<Payment[]>(clinic, "journalpayments", { client_id: patientId, limit: 100 }),

  checks: (clinic: ClinicId, patientId: number) => list<PaymentCheck[]>(clinic, "paymentchecks", { patient_id: patientId, limit: 100 }),

  workTime: (clinic: ClinicId, userId: number, day: number) => list<WorkTime[]>(clinic, "worktime", { user_id: userId, day, limit: 50 }),

  createAppointment: (clinic: ClinicId, request: AppointmentRequest) => mutate<CreatedAppointment>(clinic, "create_appointment", request),

  cancelAppointment: async (clinic: ClinicId, id: number, comment?: string) =>
    unwrap(await command<Envelope<CancelledAppointment>>("my_doc_cancel_appointment", { clinic, id, query: toQuery({ comment }) })),
};
