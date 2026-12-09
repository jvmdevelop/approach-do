export type ClinicId = string;

export type Clinic = { id: ClinicId; name: string };

export type Pagination = Record<string, number | string | boolean | null>;

export type Envelope<T> = {
  IsSuccess: boolean;
  Error: string | null;
  Data: T | null;
  Pagination: Pagination | null;
};

export type Query = Record<string, string | number | undefined>;

export type Resource =
  | "branches" | "patients" | "patientsources" | "services" | "servicecategories"
  | "patient-seeing" | "journal" | "journaldatalog" | "journalpayments"
  | "cashboxes" | "cashboxitems" | "cashshifts" | "worktime" | "users" | "positions"
  | "userpositions" | "paymentchecks" | "countries" | "bookingservices" | "bookingstaff"
  | "bookingavailability" | "reviews";

export type Mutation = "create_patient" | "create_payment" | "cancel_payment" | "create_appointment";

export type Branch = { id: number; name: string; short_name: string | null; director?: string | null; bin?: string | null };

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

export type PatientSource = { id: number; name: string };

export type Country = { id: number; flag: string; name: string; prefix: string; code: string; mask: string };

export type Service = { id: number; branch_id: number; cat_id: number; name: string; cost: string | number; duration: number; status: number };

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

export type BookingServices = { categories: BookingCategory[]; services: BookingService[] };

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

export type JournalDetail = { detail_id: number; service_id: number; cost: number; serv_cost: number; duration: number; detail_status: number };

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
  details: JournalDetail[];
};

export type SeeingDetail = { detail_id: number; group_num: number; group_name: string; data: string };

export type Seeing = { id: number; patient_id: number; user_id: number; create_date: number; status: number; branch_id: number; details: SeeingDetail[] };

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

export type PaymentCheck = { id: number; number: string; patient_id: number; money: number; type: number; time: number; url: string | null; status: number; branch_id: number };

export type WorkTime = { id: number; branch_id: number; day: number; time_from: number; time_to: number; user_id: number; doc_id: number };

export type AppointmentRequest = {
  branch_id: number;
  master_id: number;
  service_ids: string;
  day: string;
  time_from: string;
  country_id: number;
  source: number;
  cl_id: number;
};

export type CreatedAppointment = {
  id: number;
  day: string;
  time_from: string;
  time_to: string;
  master_id: number;
  patient_id: number;
  is_new_patient: boolean;
  total_cost: number;
  duration: number;
};

export type CancelledAppointment = { id: number; status: 0; calling_res: string | null; comment: string | null; cancelled_at: string };

export class ApiFailure extends Error {
  constructor(message: string, readonly details: string | null = null) {
    super(message);
    this.name = "ApiFailure";
  }
}
