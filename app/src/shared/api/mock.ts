import type {
  Availability, BookingServices, BookingStaff, Branch, Clinic, Envelope, JournalRecord, Patient,
  Payment, PaymentCheck, Seeing, Service, User, WorkTime,
} from "./types";

const ALMATY_OFFSET = 5 * 3600;
const DAY = 86400;

function almatyMidnight(date: Date) {
  const local = Math.floor((date.getTime() / 1000 + ALMATY_OFFSET) / DAY) * DAY;
  return local - ALMATY_OFFSET;
}

function isoDay(ts: number) {
  return new Date((ts + ALMATY_OFFSET) * 1000).toISOString().slice(0, 10);
}

function parseDay(value: string) {
  return /^\d+$/.test(value) ? Number(value) : Math.floor(Date.parse(`${value}T00:00:00+05:00`) / 1000);
}

function hm(seconds: number) {
  return `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}`;
}

type ClinicData = {
  clinic: Clinic;
  branches: Branch[];
  users: User[];
  staff: (BookingStaff & { branch_id: number; services: number[] })[];
  services: (Service & { cat_id: number })[];
  categories: { id: number; name: string; branch_id: number }[];
  patients: Patient[];
  journal: JournalRecord[];
  seeings: Seeing[];
  payments: Payment[];
  checks: PaymentCheck[];
};

const today = almatyMidnight(new Date());

function buildClinic(index: number, name: string, branchNames: string[], doctors: [string, string, string][]): ClinicData {
  const base = index * 1000;
  const branches = branchNames.map((branchName, i) => ({ id: base + i + 1, name: branchName, short_name: branchName.split(" ")[0], director: null, bin: null }));
  const categories = [
    { id: base + 11, name: "Консультации", branch_id: branches[0].id },
    { id: base + 12, name: "УЗИ-диагностика", branch_id: branches[0].id },
  ];
  const services = [
    { id: base + 101, branch_id: branches[0].id, cat_id: base + 11, name: "Консультация терапевта", cost: 9000, duration: 1800, status: 1 },
    { id: base + 102, branch_id: branches[0].id, cat_id: base + 11, name: "Консультация кардиолога", cost: 12000, duration: 1800, status: 1 },
    { id: base + 103, branch_id: branches[0].id, cat_id: base + 12, name: "УЗИ органов брюшной полости", cost: 8500, duration: 1200, status: 1 },
    { id: base + 104, branch_id: branches[0].id, cat_id: base + 12, name: "УЗИ щитовидной железы", cost: 6500, duration: 900, status: 1 },
  ];
  const users = doctors.map(([fullname, username], i) => ({ id: base + 201 + i, fullname, username }));
  const staff = doctors.map(([fullname, , position], i) => ({
    id: base + 201 + i, branch_id: branches[0].id, fullname, position, photo: null,
    reviews_count: 8 + i * 5, rating: 5 - (i % 2), duration: null, cost: null,
    services: i === 0 ? [base + 101] : i === 1 ? [base + 102, base + 101] : [base + 103, base + 104],
  }));
  const patients: Patient[] = [
    { id: base + 501, branch_id: branches[0].id, fio: "Сейткали Айгерим Нурлановна", dob: "1992-04-11", sex: 0, phone: "+7 701 111 22 33", iin: "920411400123", online_access: 1 },
    { id: base + 502, branch_id: branches[0].id, fio: "Петров Артём Сергеевич", dob: "1985-09-30", sex: 1, phone: "+7 702 444 55 66", iin: "850930300456", online_access: 1 },
  ];
  const journal: JournalRecord[] = [
    { id: base + 701, patient_id: base + 501, day: today + DAY * 2, timefrom: today + DAY * 2 + 10 * 3600, timeto: today + DAY * 2 + 10.5 * 3600, comment: "Api", master_id: base + 201, status: 4, rec_status: 1, branch_id: branches[0].id, details: [{ detail_id: 1, service_id: base + 101, cost: 9000, serv_cost: 9000, duration: 1800, detail_status: 1 }] },
    { id: base + 702, patient_id: base + 501, day: today - DAY * 20, timefrom: today - DAY * 20 + 15 * 3600, timeto: today - DAY * 20 + 15.33 * 3600, comment: null, master_id: base + 203, status: 2, rec_status: 1, branch_id: branches[0].id, details: [{ detail_id: 2, service_id: base + 103, cost: 8500, serv_cost: 8500, duration: 1200, detail_status: 1 }] },
    { id: base + 703, patient_id: base + 502, day: today, timefrom: today + 11 * 3600, timeto: today + 11.5 * 3600, comment: null, master_id: base + 201, status: 1, rec_status: 1, branch_id: branches[0].id, details: [{ detail_id: 3, service_id: base + 101, cost: 9000, serv_cost: 9000, duration: 1800, detail_status: 1 }] },
    { id: base + 704, patient_id: base + 501, day: today, timefrom: today + 14 * 3600, timeto: today + 14.5 * 3600, comment: null, master_id: base + 201, status: 4, rec_status: 1, branch_id: branches[0].id, details: [{ detail_id: 4, service_id: base + 101, cost: 9000, serv_cost: 9000, duration: 1800, detail_status: 1 }] },
  ];
  const seeings: Seeing[] = [{
    id: base + 801, patient_id: base + 501, user_id: base + 203, create_date: today - DAY * 20 + 15.4 * 3600, status: 1, branch_id: branches[0].id,
    details: [
      { detail_id: 1, group_num: 1, group_name: "Жалобы", data: "Тяжесть в правом подреберье после еды." },
      { detail_id: 2, group_num: 2, group_name: "Заключение", data: "Эхо-признаки диффузных изменений печени. Желчный пузырь без конкрементов." },
      { detail_id: 3, group_num: 3, group_name: "Рекомендации", data: "Консультация гастроэнтеролога. Контроль УЗИ через 6 месяцев." },
    ],
  }];
  const payments: Payment[] = [{ id: base + 901, operation_type: "income", record_id: base + 702, client_id: base + 501, money: "8500.00", status: 1, date: today - DAY * 20, check_id: base + 951, branch_id: branches[0].id }];
  const checks: PaymentCheck[] = [{ id: base + 951, number: `31200${base + 951}`, patient_id: base + 501, money: 8500, type: 2, time: today - DAY * 20 + 15.5 * 3600, url: null, status: 1, branch_id: branches[0].id }];
  return { clinic: { id: `clinic-${index}`, name }, branches, users, staff, services, categories, patients, journal, seeings, payments, checks };
}

const data: ClinicData[] = [
  buildClinic(1, "Медцентр «Шипагер» (демо)", ["Шипагер Алматы, Абая 10", "Шипагер Алматы, Сатпаева 3"], [
    ["Ахметова Динара Болатовна", "akhmetova", "Врач-терапевт"],
    ["Ким Виктор Олегович", "kim", "Кардиолог"],
    ["Жумабаев Ерлан Маратович", "zhumabaev", "Врач УЗИ"],
  ]),
  buildClinic(2, "Клиника «Дария» (демо)", ["Дария Астана, Кабанбай батыра 15"], [
    ["Исаева Мадина Руслановна", "isaeva", "Врач-терапевт"],
    ["Ли Андрей Петрович", "li", "Кардиолог"],
    ["Тулегенов Арман Серикович", "tulegenov", "Врач УЗИ"],
  ]),
];

let nextId = 9000;

function ok<T>(Data: T): Envelope<T> {
  return { IsSuccess: true, Error: null, Data, Pagination: null };
}

function fail(Error: string): Envelope<never> {
  return { IsSuccess: false, Error, Data: null, Pagination: null };
}

function digits(value: string | null | undefined) {
  return (value ?? "").replace(/\D/g, "");
}

function workingSlots(clinic: ClinicData, staffId: number, day: number, duration: number) {
  const busy = clinic.journal.filter((r) => r.master_id === staffId && r.rec_status === 1 && r.day === day).map((r) => [r.timefrom - day, r.timeto - day]);
  const slots = [];
  for (let from = 9 * 3600; from + duration <= 18 * 3600; from += 1800) {
    const to = from + duration;
    if (day === today && from + day < Date.now() / 1000) continue;
    if (busy.some(([a, b]) => from < b && to > a)) continue;
    if (from === 13 * 3600) continue;
    slots.push({ from, to, from_time: hm(from), to_time: hm(to) });
  }
  return slots;
}

function handleList(clinic: ClinicData, resource: string, q: Record<string, string>): Envelope<unknown> {
  const num = (key: string) => (q[key] === undefined ? undefined : Number(q[key]));
  switch (resource) {
    case "branches": return ok(clinic.branches);
    case "patients": {
      const phone = digits(q.phone);
      return ok(clinic.patients.filter((p) => (!q.id || p.id === num("id")) && (!phone || digits(p.phone).endsWith(phone.slice(-10))) && (!q.iin || p.iin === q.iin)));
    }
    case "users": return ok(clinic.users.filter((u) => !q.username || u.username === q.username));
    case "services": return ok(clinic.services);
    case "patientsources": return ok([{ id: 1, name: "Мобильное приложение" }]);
    case "countries": return ok([{ id: 1, flag: "🇰🇿", name: "Казахстан", prefix: "7", code: "KZ", mask: "999 999 9999" }]);
    case "bookingservices": {
      const services = clinic.services.map((s) => ({ ...s, cost: Number(s.cost), minCost: Number(s.cost), maxCost: Number(s.cost), slots_count: 24, first_date: isoDay(today) }));
      return ok<BookingServices>({ categories: clinic.categories, services });
    }
    case "bookingstaff": {
      const ids = (q.service_ids ?? "").split(",").filter(Boolean).map(Number);
      const service = clinic.services.find((s) => s.id === ids[0]);
      return ok(clinic.staff.filter((s) => ids.every((id) => s.services.includes(id))).map(({ services: _services, branch_id: _branch, ...s }) => ({ ...s, duration: service?.duration ?? null, cost: service ? Number(service.cost) : null })));
    }
    case "bookingavailability": {
      const staffId = num("staff_id") ?? 0;
      const ids = (q.service_ids ?? "").split(",").filter(Boolean).map(Number);
      const duration = clinic.services.filter((s) => ids.includes(s.id)).reduce((sum, s) => sum + s.duration, 0) || 1800;
      const dates = Array.from({ length: 14 }, (_, i) => today + DAY * i).filter((d) => new Date((d + ALMATY_OFFSET) * 1000).getUTCDay() !== 0 && workingSlots(clinic, staffId, d, duration).length > 0);
      const day = q.datetime ? parseDay(q.datetime) : dates[0];
      if (q.datetime && !/^\d{4}-\d{2}-\d{2}$/.test(q.datetime)) return fail("Неверный формат datetime. Ожидается YYYY-MM-DD.");
      return ok<Availability>({ date: day ? isoDay(day) : null, date_ts: day ?? null, master_id: staffId, service_ids: ids, min_duration: duration, slots: day && dates.includes(day) ? workingSlots(clinic, staffId, day, duration) : [], available_dates: dates.map(isoDay) });
    }
    case "journal": {
      const day = q.day ? parseDay(q.day) : undefined;
      return ok(clinic.journal.filter((r) => (!q.patient_id || r.patient_id === num("patient_id")) && (!q.master_id || r.master_id === num("master_id")) && (day === undefined || r.day === day) && (q.rec_status === undefined || r.rec_status === num("rec_status"))).sort((a, b) => a.timefrom - b.timefrom));
    }
    case "patient-seeing": return ok(clinic.seeings.filter((s) => (!q.patient_id || s.patient_id === num("patient_id")) && (!q.user_id || s.user_id === num("user_id"))));
    case "journalpayments": return ok(clinic.payments.filter((p) => !q.client_id || p.client_id === num("client_id")));
    case "paymentchecks": return ok(clinic.checks.filter((c) => !q.patient_id || c.patient_id === num("patient_id")));
    case "worktime": {
      const day = num("day") ?? today;
      return ok<WorkTime[]>([{ id: 1, branch_id: clinic.branches[0].id, day, time_from: day + 9 * 3600, time_to: day + 18 * 3600, user_id: num("user_id") ?? 0, doc_id: num("user_id") ?? 0 }]);
    }
    default: return ok([]);
  }
}

function createAppointment(clinic: ClinicData, body: Record<string, unknown>): Envelope<unknown> {
  const patient = clinic.patients.find((p) => p.id === Number(body.cl_id));
  if (!patient) return fail("Пациент не найден.");
  if (patient.online_access !== 1) return fail("У пациента нет доступа к онлайн-записи.");
  const masterId = Number(body.master_id);
  const ids = String(body.service_ids).split(",").map(Number);
  const services = clinic.services.filter((s) => ids.includes(s.id));
  const duration = services.reduce((sum, s) => sum + s.duration, 0);
  const day = parseDay(String(body.day));
  const [h, m] = String(body.time_from).split(":").map(Number);
  const from = h * 3600 + m * 60;
  if (!workingSlots(clinic, masterId, day, duration).some((s) => s.from === from)) return fail("Выбранное время уже занято.");
  const record: JournalRecord = {
    id: nextId++, patient_id: patient.id, day, timefrom: day + from, timeto: day + from + duration, comment: "Api", master_id: masterId, status: 1, rec_status: 1,
    branch_id: Number(body.branch_id), details: services.map((s, i) => ({ detail_id: i + 1, service_id: s.id, cost: Number(s.cost), serv_cost: Number(s.cost), duration: s.duration, detail_status: 1 })),
  };
  clinic.journal.push(record);
  return ok({ id: record.id, token: "demo", day: isoDay(day), time_from: hm(from), time_to: hm(from + duration), master_id: masterId, patient_id: patient.id, is_new_patient: false, total_cost: services.reduce((sum, s) => sum + Number(s.cost), 0), duration });
}

export async function mockCommand<T>(name: string, args: Record<string, unknown>): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (name === "my_doc_clinics") return data.map((d) => d.clinic) as T;
  const clinic = data.find((d) => d.clinic.id === args.clinic);
  if (!clinic) throw { message: "Выбранная клиника не подключена к приложению.", details: null };
  switch (name) {
    case "my_doc_list": return handleList(clinic, String(args.resource), args.query as Record<string, string>) as T;
    case "my_doc_mutate":
      if (args.action === "create_appointment") return createAppointment(clinic, args.body as Record<string, unknown>) as T;
      return fail("Недоступно в демо-режиме.") as T;
    case "my_doc_cancel_appointment": {
      const record = clinic.journal.find((r) => r.id === Number(args.id));
      if (!record) return fail("Запись не найдена.") as T;
      record.rec_status = 0;
      const query = args.query as Record<string, string>;
      return ok({ id: record.id, status: 0, calling_res: null, comment: query.comment ?? null, cancelled_at: new Date().toISOString().slice(0, 19).replace("T", " ") }) as T;
    }
    default: throw { message: `Unknown command ${name}`, details: null };
  }
}
