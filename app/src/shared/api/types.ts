export type ClinicId = string;

export type Clinic = { id: ClinicId; name: string; code_login?: boolean };

export type Branch = {
  id: number;
  name: string;
  short_name: string | null;
  director?: string | null;
  bin?: string | null;
};

export type Patient = {
  id: number;
  branch_id: number;
  fio: string;
  dob: string | null;
  sex: number | null;
  phone: string | null;
  iin: string | null;
  online_access: number;
};

export type User = { id: number; fullname: string; username: string };

export type Service = {
  id: number;
  branch_id: number;
  cat_id: number;
  name: string;
  cost: string | number;
  duration: number;
  status: number;
};

export type BookingCategory = { id: number; name: string; branch_id: number };

export type BookingService = {
  id: number;
  cat_id: number;
  branch_id: number;
  name: string;
  cost: number;
  minCost: number;
  maxCost: number;
  duration: number;
  slots_count: number;
  first_date: string | null;
};

export type BookingServices = { categories: BookingCategory[]; services: BookingService[]; mode?: "request" };

export type BookingStaff = {
  id: number;
  fullname: string;
  position: string | null;
  photo: string | null;
  reviews_count: number;
  rating: number | null;
  duration: number | null;
  cost: number | null;
};

export type Slot = { from: number; to: number; from_time: string; to_time: string };

export type Availability = {
  date: string | null;
  date_ts: number | null;
  master_id: number;
  service_ids: number[];
  min_duration: number | null;
  slots: Slot[];
  available_dates: string[];
};

export type JournalDetail = {
  detail_id: number;
  service_id: number;
  cost: number;
  serv_cost: number;
  duration: number;
  detail_status: number;
};

export type JournalRecord = {
  id: number;
  patient_id: number;
  day: number;
  timefrom: number;
  timeto: number;
  comment: string | null;
  master_id: number;
  status: number;
  rec_status: number;
  branch_id: number;
  request?: boolean;
  confirmed?: boolean;
  waiting?: boolean;
  details: JournalDetail[];
};

export type Offer = { id: number; record_id: number; master_id: number; day: number; timefrom: number };

export type NotificationKind = "created" | "moved" | "cancelled";

export type Notification = {
  id: number;
  kind: NotificationKind;
  record_id: number;
  patient_id: number;
  master_id: number | null;
  day: number;
  timefrom: number;
  at: number;
  fio?: string | null;
};

export type DoctorPatient = { id: number; fio: string | null; day: number };

export type SeeingDetail = { detail_id: number; group_num: number; group_name: string; data: string };

export type Seeing = {
  id: number;
  patient_id: number;
  user_id: number;
  create_date: number;
  status: number;
  branch_id: number;
  local?: boolean;
  sent?: boolean;
  details: SeeingDetail[];
};

export type ProtocolSection = { name: string; text: string };

export type LabValue = { name: string; value: string; unit: string; range: string; flag: "low" | "high" | null };

export type LabItem = {
  id: string;
  at: number;
  name: string;
  state: "planned" | "taken" | "ready";
  values: LabValue[];
};

export type Labs = { results: boolean; items: LabItem[] };

export type AccessEntry = { at: number; actor_id: number; actor_name: string; action: "card" | "protocol" };

export type Payment = {
  id: number;
  operation_type: "income" | "expense" | "refund" | string;
  record_id: number;
  client_id: number;
  money: string | number;
  status: number;
  date: number;
  check_id: number | null;
  branch_id: number;
};

export type PaymentCheck = {
  id: number;
  number: string;
  patient_id: number;
  money: number;
  type: number;
  time: number;
  url: string | null;
  status: number;
  branch_id: number;
};

export type WorkTime = {
  id: number;
  branch_id: number;
  day: number;
  time_from: number;
  time_to: number;
  user_id: number;
  doc_id: number;
};

export type AppointmentRequest = {
  branch_id: number;
  master_id: number;
  service_ids: string;
  day: string;
  time_from: string;
};

export type RegisterRequest = AppointmentRequest & {
  clinic: ClinicId;
  fio: string;
  dob: string;
  sex: 0 | 1;
  phone: string;
  iin: string;
};

export type CreatedAppointment = {
  id: number;
  day: string;
  time_from: string;
  time_to: string;
  master_id: number;
  patient_id: number;
  is_new_patient: boolean;
  request?: boolean;
  total_cost: number;
  duration: number;
};

export type CancelledAppointment = {
  id: number;
  status: 0;
  calling_res: string | null;
  comment: string | null;
  cancelled_at: string;
};

export type Role = "patient" | "doctor" | "manager";

export type Tally = {
  records: number;
  arrived: number;
  missed: number;
  waiting: number;
  cancelled: number;
  booked: number;
  revenue: number;
  planned: number;
};

export type PulseSlot = { from: number; to: number; status?: number; request?: boolean; clinic?: string };

export type PulseDoctor = {
  id: number;
  name: string | null;
  position: string | null;
  tally: Tally;
  shift: number;
  hours: [number, number] | null;
  free_slots: number;
  next_free: string | null;
  timeline: PulseSlot[];
  linked: string[];
};

export type PulseEvent = {
  at: number;
  kind: "created" | "moved" | "cancelled";
  doctor: string | null;
  visit_day: string | null;
  visit_time: string | null;
};

export type Pulse = {
  day: string;
  totals: Tally;
  shift: number;
  free_slots: number;
  doctors: PulseDoctor[];
  week: { day: string; tally: Tally }[];
  events: PulseEvent[];
};

export type AppStats = {
  days: number;
  confirmed: number;
  refilled: number;
  waiting: number;
  protocols: number;
  sent: number;
  accounts: number;
  requests: number;
};

export type ClinicAuditEntry = AccessEntry & { patient_id: number };

export type SessionUser = { role: Role; clinic: Clinic; personId: number; name: string; branchId: number | null };

export type AuthResult = { token: string; user: SessionUser };

export type RegisterResult = AuthResult & { password: string; appointment: CreatedAppointment };

export type IssuedPassword = { login: string; password: string };

export type BusyElsewhere = { clinic: string; timefrom: number; timeto: number };

export type Schedule = {
  records: JournalRecord[];
  worktime: WorkTime[];
  elsewhere?: BusyElsewhere[];
  linked?: string[];
  travel?: number;
};

export type StaffName = { id: number; fullname: string; position?: string | null; photo?: string | null };

export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    readonly details: string | null = null,
    readonly status = 0,
  ) {
    super(code);
    this.name = "ApiFailure";
  }
}

export type ChatMessage = { id: number; author: "patient" | "staff"; author_name: string; text: string; at: number };

export type ChatThread = {
  patient_id: number;
  doctor_id: number;
  fio?: string | null;
  last: ChatMessage | null;
  unread: number;
};

export type AiStatus = {
  enabled: boolean;
  usage?: { model: string; requests: number; prompt_tokens: number; completion_tokens: number };
};

export type AiProtocol = { fields: Record<string, string>; icd: { code: string; name: string }[] };

export type AiText = { text: string | null; empty?: boolean; at?: number };
