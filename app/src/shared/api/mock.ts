import type {
  Availability,
  BookingServices,
  BookingStaff,
  Branch,
  Clinic,
  JournalRecord,
  Notification,
  NotificationKind,
  Patient,
  Payment,
  PaymentCheck,
  Seeing,
  Service,
  User,
  WorkTime,
} from "./types";
import { dobMatchesIin, iinProblem } from "../lib/iin";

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

function phpString(value: string) {
  return `s:${new TextEncoder().encode(value).length}:"${value}";`;
}

function protocol(...fields: [label: string, type: string, options: string, value: string][]) {
  const rows = fields.map(
    ([label, type, options, value], i) =>
      `i:${i};a:6:{${[label, type, options, "1778848890", "1,1", value].map((cell, j) => `i:${j};${phpString(cell)}`).join("")}}`,
  );
  return `a:${rows.length}:{${rows.join("")}}`;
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

function buildClinic(
  index: number,
  name: string,
  branchNames: string[],
  doctors: [string, string, string][],
): ClinicData {
  const base = index * 1000;
  const branches = branchNames.map((branchName, i) => ({
    id: base + i + 1,
    name: branchName,
    short_name: branchName.split(" ")[0],
    director: null,
    bin: null,
  }));
  const categories = [
    { id: base + 11, name: "Консультации", branch_id: branches[0].id },
    { id: base + 12, name: "УЗИ-диагностика", branch_id: branches[0].id },
  ];
  const services = [
    {
      id: base + 101,
      branch_id: branches[0].id,
      cat_id: base + 11,
      name: "Консультация терапевта",
      cost: 9000,
      duration: 1800,
      status: 1,
    },
    {
      id: base + 102,
      branch_id: branches[0].id,
      cat_id: base + 11,
      name: "Консультация кардиолога",
      cost: 12000,
      duration: 1800,
      status: 1,
    },
    {
      id: base + 103,
      branch_id: branches[0].id,
      cat_id: base + 12,
      name: "УЗИ органов брюшной полости",
      cost: 8500,
      duration: 1200,
      status: 1,
    },
    {
      id: base + 104,
      branch_id: branches[0].id,
      cat_id: base + 12,
      name: "УЗИ щитовидной железы",
      cost: 6500,
      duration: 900,
      status: 1,
    },
  ];
  const users = doctors.map(([fullname, username], i) => ({ id: base + 201 + i, fullname, username }));
  const staff = doctors.map(([fullname, , position], i) => ({
    id: base + 201 + i,
    branch_id: branches[0].id,
    fullname,
    position,
    photo: null,
    reviews_count: 8 + i * 5,
    rating: 5 - (i % 2),
    duration: null,
    cost: null,
    services: i === 0 ? [base + 101] : i === 1 ? [base + 102, base + 101] : [base + 103, base + 104],
  }));
  const patients: Patient[] = [
    {
      id: base + 501,
      branch_id: branches[0].id,
      fio: "Сейткали Айгерим Нурлановна",
      dob: "11.04.1992",
      sex: 0,
      phone: "+7 701 111 22 33",
      iin: "920411400121",
      online_access: 1,
    },
    {
      id: base + 502,
      branch_id: branches[0].id,
      fio: "Петров Артём Сергеевич",
      dob: "30.09.1985",
      sex: 1,
      phone: "+7 702 444 55 66",
      iin: "850930300459",
      online_access: 1,
    },
  ];
  const journal: JournalRecord[] = [
    {
      id: base + 701,
      patient_id: base + 501,
      day: today + DAY * 2,
      timefrom: 10 * 3600,
      timeto: 10.5 * 3600,
      comment: "Api",
      master_id: base + 201,
      status: 4,
      rec_status: 1,
      branch_id: branches[0].id,
      details: [
        { detail_id: 1, service_id: base + 101, cost: 9000, serv_cost: 9000, duration: 1800, detail_status: 1 },
      ],
    },
    {
      id: base + 702,
      patient_id: base + 501,
      day: today - DAY * 20,
      timefrom: 15 * 3600,
      timeto: 15 * 3600 + 1200,
      comment: null,
      master_id: base + 203,
      status: 2,
      rec_status: 1,
      branch_id: branches[0].id,
      details: [
        { detail_id: 2, service_id: base + 103, cost: 8500, serv_cost: 8500, duration: 1200, detail_status: 1 },
      ],
    },
    {
      id: base + 703,
      patient_id: base + 502,
      day: today,
      timefrom: 11 * 3600,
      timeto: 11.5 * 3600,
      comment: null,
      master_id: base + 201,
      status: 1,
      rec_status: 1,
      branch_id: branches[0].id,
      details: [
        { detail_id: 3, service_id: base + 101, cost: 9000, serv_cost: 9000, duration: 1800, detail_status: 1 },
      ],
    },
    {
      id: base + 704,
      patient_id: base + 501,
      day: today,
      timefrom: 14 * 3600,
      timeto: 14.5 * 3600,
      comment: null,
      master_id: base + 201,
      status: 4,
      rec_status: 1,
      branch_id: branches[0].id,
      details: [
        { detail_id: 4, service_id: base + 101, cost: 9000, serv_cost: 9000, duration: 1800, detail_status: 1 },
      ],
    },
  ];
  const seeings: Seeing[] = [
    {
      id: base + 801,
      patient_id: base + 501,
      user_id: base + 203,
      create_date: today - DAY * 20 + 15.4 * 3600,
      status: 1,
      branch_id: branches[0].id,
      details: [
        {
          detail_id: 1,
          group_num: 1,
          group_name: "Жалобы",
          data: protocol(["Жалобы ", "textarea", "", "<p>Тяжесть в правом подреберье после еды.</p>"]),
        },
        {
          detail_id: 2,
          group_num: 2,
          group_name: "Заключение",
          data: protocol(
            ["Толщина правой доли ", "numbers", "мм", "142"],
            ["Контуры ", "select2", "ровные|неровные", "ровные"],
            [
              " ",
              "textarea",
              "",
              "<p>Эхо-признаки диффузных изменений печени.</p><p>Желчный пузырь без конкрементов.</p>",
            ],
          ),
        },
        {
          detail_id: 3,
          group_num: 3,
          group_name: "Рекомендации",
          data: protocol([
            " ",
            "textarea",
            "",
            "<ul><li>Консультация гастроэнтеролога</li><li>Контроль УЗИ через 6 месяцев</li></ul>",
          ]),
        },
      ],
    },
  ];
  const payments: Payment[] = [
    {
      id: base + 901,
      operation_type: "income",
      record_id: base + 702,
      client_id: base + 501,
      money: "8500.00",
      status: 1,
      date: today - DAY * 20,
      check_id: base + 951,
      branch_id: branches[0].id,
    },
  ];
  const checks: PaymentCheck[] = [
    {
      id: base + 951,
      number: `31200${base + 951}`,
      patient_id: base + 501,
      money: 8500,
      type: 2,
      time: today - DAY * 20 + 15.5 * 3600,
      url: null,
      status: 1,
      branch_id: branches[0].id,
    },
  ];
  return {
    clinic: { id: `clinic-${index}`, name },
    branches,
    users,
    staff,
    services,
    categories,
    patients,
    journal,
    seeings,
    payments,
    checks,
  };
}

const data: ClinicData[] = [
  buildClinic(
    1,
    "Медцентр «Шипагер» (демо)",
    ["Шипагер Алматы, Абая 10", "Шипагер Алматы, Сатпаева 3"],
    [
      ["Ахметова Динара Болатовна", "akhmetova", "Врач-терапевт"],
      ["Ким Виктор Олегович", "kim", "Кардиолог"],
      ["Жумабаев Ерлан Маратович", "zhumabaev", "Врач УЗИ"],
    ],
  ),
  buildClinic(
    2,
    "Клиника «Дария» (демо)",
    ["Дария Астана, Кабанбай батыра 15"],
    [
      ["Исаева Мадина Руслановна", "isaeva", "Врач-терапевт"],
      ["Ли Андрей Петрович", "li", "Кардиолог"],
      ["Тулегенов Арман Серикович", "tulegenov", "Врач УЗИ"],
    ],
  ),
];

let nextId = 9000;

type Raw = { status: number; body: unknown };

const ok = (body: unknown): Raw => ({ status: 200, body });
const fail = (status: number, error: string, details: string | null = null): Raw => ({
  status,
  body: { error, details },
});

function digits(value: string | null | undefined) {
  return (value ?? "").replace(/\D/g, "");
}

function normalizePhone(value: string) {
  const d = digits(value);
  if (d.length === 10) return `7${d}`;
  if (d.length === 11 && d.startsWith("8")) return `7${d.slice(1)}`;
  return d;
}

const TRAVEL = 30 * 60;

function linkedClinics(clinic: ClinicData, staffId: number) {
  return clinic === data[0] && staffId === data[0].users.find((u) => u.username === "akhmetova")?.id ? [data[1]] : [];
}

function busyElsewhere(clinic: ClinicData, staffId: number, day: number) {
  const weekday = new Date((day + ALMATY_OFFSET) * 1000).getUTCDay();
  if (weekday === 0) return [];
  return linkedClinics(clinic, staffId).map((other) => ({
    clinic: other.clinic.name,
    timefrom: 16.5 * 3600,
    timeto: 18 * 3600,
  }));
}

function workingSlots(clinic: ClinicData, staffId: number, day: number, duration: number) {
  const busy = [
    ...clinic.journal
      .filter((r) => r.master_id === staffId && r.rec_status === 1 && r.day === day)
      .map((r) => [r.timefrom, r.timeto]),
    ...busyElsewhere(clinic, staffId, day).map((b) => [b.timefrom - TRAVEL, b.timeto + TRAVEL]),
  ];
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

type DemoUser = {
  clinic: ClinicData;
  role: "patient" | "doctor" | "manager";
  personId: number;
  name: string;
  branchId: number | null;
};

const registered = new Map<string, DemoUser>();

const MANAGER_NAME = "Руководитель клиники";
const SHIFT: [number, number] = [9 * 3600, 18 * 3600];

function emptyTally() {
  return { records: 0, arrived: 0, missed: 0, waiting: 0, cancelled: 0, booked: 0, revenue: 0, planned: 0 };
}

function addTally(tally: ReturnType<typeof emptyTally>, record: JournalRecord) {
  if (record.rec_status === 0) {
    tally.cancelled += 1;
    return;
  }
  const cost = record.details.filter((d) => d.detail_status !== 0).reduce((sum, d) => sum + Number(d.cost), 0);
  tally.records += 1;
  tally.planned += cost;
  tally.booked += record.timeto - record.timefrom;
  if (record.status === 2) {
    tally.arrived += 1;
    tally.revenue += cost;
  } else if (record.status === 3) tally.missed += 1;
  else tally.waiting += 1;
}

function managerRoute(clinic: ClinicData, path: string, q: URLSearchParams): Raw {
  if (path === "/api/manager/app")
    return ok({ days: 30, confirmed: 4, refilled: 2, waiting: 1, protocols: 6, sent: 0, accounts: 3, requests: 0 });
  if (path === "/api/manager/audit")
    return ok(
      clinic.users
        .slice(0, 2)
        .flatMap((u, i) => [
          {
            at: today + 10 * 3600 + i * 900,
            actor_id: u.id,
            actor_name: u.fullname,
            action: "card",
            patient_id: clinic.patients[i]?.id ?? 0,
          },
          {
            at: today + 10 * 3600 + i * 900 + 600,
            actor_id: u.id,
            actor_name: u.fullname,
            action: "protocol",
            patient_id: clinic.patients[i]?.id ?? 0,
          },
        ])
        .sort((a, b) => b.at - a.at),
    );
  if (path !== "/api/manager/pulse") return fail(404, "not_found");
  const day = parseDay(q.get("day") ?? isoDay(today));
  const branch = q.get("branch_id") ? Number(q.get("branch_id")) : null;
  const inBranch = (branchId: number) => branch === null || branchId === branch;
  const weekday = new Date((day + ALMATY_OFFSET) * 1000).getUTCDay();
  const records = clinic.journal.filter((r) => r.day === day && inBranch(r.branch_id));
  const totals = emptyTally();
  let shiftTotal = 0;
  let freeTotal = 0;
  const doctors = clinic.staff
    .filter((s) => inBranch(s.branch_id))
    .map((s) => {
      const mine = records.filter((r) => r.master_id === s.id);
      const tally = emptyTally();
      mine.forEach((r) => addTally(tally, r));
      const shift = weekday === 0 ? 0 : SHIFT[1] - SHIFT[0];
      const free = weekday === 0 || day < today ? [] : workingSlots(clinic, s.id, day, 1800);
      const elsewhere = busyElsewhere(clinic, s.id, day);
      Object.entries(tally).forEach(([key, value]) => {
        totals[key as keyof typeof totals] += value;
      });
      shiftTotal += shift;
      freeTotal += free.length;
      return {
        id: s.id,
        name: s.fullname,
        position: s.position,
        tally,
        shift,
        hours: shift ? SHIFT : null,
        free_slots: free.length,
        next_free: free[0]?.from_time ?? null,
        timeline: [
          ...mine
            .filter((r) => r.rec_status !== 0)
            .map((r) => ({ from: r.timefrom, to: r.timeto, status: r.status, request: false })),
          ...elsewhere.map((b) => ({ from: b.timefrom, to: b.timeto, clinic: b.clinic })),
        ].sort((a, b) => a.from - b.from),
        linked: linkedClinics(clinic, s.id).map((other) => other.clinic.name),
      };
    })
    .filter((d) => d.shift > 0 || d.tally.records + d.tally.cancelled > 0);
  const week = Array.from({ length: 14 }, (_, i) => {
    const date = day + (i - 6) * DAY;
    const tally = emptyTally();
    clinic.journal.filter((r) => r.day === date && inBranch(r.branch_id)).forEach((r) => addTally(tally, r));
    return { day: isoDay(date), tally };
  });
  const events = notes
    .filter((n) => n.at >= day && n.at < day + DAY)
    .map((n) => ({
      at: n.at,
      kind: n.kind,
      doctor: clinic.users.find((u) => u.id === n.master_id)?.fullname ?? null,
      visit_day: isoDay(n.day),
      visit_time: hm(n.timefrom),
    }));
  return ok({ day: isoDay(day), totals, shift: shiftTotal, free_slots: freeTotal, doctors, week, events });
}

function sessionFor(user: DemoUser) {
  const token = `demo.${user.clinic.clinic.id}.${user.role}.${user.personId}`;
  return {
    token,
    user: {
      role: user.role,
      clinic: user.clinic.clinic,
      personId: user.personId,
      name: user.name,
      branchId: user.branchId,
    },
  };
}

function fromToken(token: string | null): DemoUser | null {
  const match = token?.match(/^demo\.(clinic-\d+)\.(patient|doctor|manager)\.(\d+)$/);
  if (!match) return null;
  const clinic = data.find((d) => d.clinic.id === match[1]);
  if (!clinic) return null;
  const personId = Number(match[3]);
  if (match[2] === "manager") return { clinic, role: "manager", personId: 0, name: MANAGER_NAME, branchId: null };
  if (match[2] === "doctor") {
    const user = clinic.users.find((u) => u.id === personId);
    return user ? { clinic, role: "doctor", personId, name: user.fullname, branchId: null } : null;
  }
  const patient = clinic.patients.find((p) => p.id === personId);
  return patient ? { clinic, role: "patient", personId, name: patient.fio, branchId: patient.branch_id } : null;
}

const notes: Notification[] = [];

function note(kind: NotificationKind, record: JournalRecord) {
  notes.unshift({
    id: notes.length + 1,
    kind,
    record_id: record.id,
    patient_id: record.patient_id,
    master_id: record.master_id,
    day: record.day,
    timefrom: record.timefrom,
    at: Math.floor(Date.now() / 1000),
  });
}

function booking(clinic: ClinicData, body: Record<string, unknown>, patientId: number): Raw {
  const masterId = Number(body.master_id);
  const ids = String(body.service_ids).split(",").map(Number);
  const services = clinic.services.filter((s) => ids.includes(s.id));
  const duration = services.reduce((sum, s) => sum + s.duration, 0);
  const day = parseDay(String(body.day));
  const [h, m] = String(body.time_from).split(":").map(Number);
  const from = h * 3600 + m * 60;
  if (!workingSlots(clinic, masterId, day, duration).some((s) => s.from === from))
    return fail(422, "upstream_rejected", "Выбранное время уже занято.");
  const record: JournalRecord = {
    id: nextId++,
    patient_id: patientId,
    day,
    timefrom: from,
    timeto: from + duration,
    comment: "Api",
    master_id: masterId,
    status: 1,
    rec_status: 1,
    branch_id: Number(body.branch_id),
    details: services.map((s, i) => ({
      detail_id: i + 1,
      service_id: s.id,
      cost: Number(s.cost),
      serv_cost: Number(s.cost),
      duration: s.duration,
      detail_status: 1,
    })),
  };
  clinic.journal.push(record);
  note("created", record);
  return ok({
    id: record.id,
    day: isoDay(day),
    time_from: hm(from),
    time_to: hm(from + duration),
    master_id: masterId,
    patient_id: patientId,
    is_new_patient: false,
    total_cost: services.reduce((sum, s) => sum + Number(s.cost), 0),
    duration,
  });
}

function publicRoute(clinic: ClinicData, rest: string, q: URLSearchParams): Raw {
  const num = (key: string) => Number(q.get(key));
  if (rest === "branches") return ok(clinic.branches);
  if (rest === "booking/services") {
    const services = clinic.services.map((s) => ({
      ...s,
      cost: Number(s.cost),
      minCost: Number(s.cost),
      maxCost: Number(s.cost),
      slots_count: 24,
      first_date: isoDay(today),
    }));
    return ok({ categories: clinic.categories, services } satisfies BookingServices);
  }
  const ids = (q.get("service_ids") ?? "").split(",").filter(Boolean).map(Number);
  if (rest === "booking/staff") {
    const service = clinic.services.find((s) => s.id === ids[0]);
    return ok(
      clinic.staff
        .filter((s) => ids.every((id) => s.services.includes(id)))
        .map(({ services: _services, branch_id: _branch, ...s }) => ({
          ...s,
          duration: service?.duration ?? null,
          cost: service ? Number(service.cost) : null,
        })),
    );
  }
  if (rest === "booking/slots") {
    const staffId = num("staff_id");
    const duration = clinic.services.filter((s) => ids.includes(s.id)).reduce((sum, s) => sum + s.duration, 0) || 1800;
    const dates = Array.from({ length: 14 }, (_, i) => today + DAY * i).filter(
      (d) =>
        new Date((d + ALMATY_OFFSET) * 1000).getUTCDay() !== 0 && workingSlots(clinic, staffId, d, duration).length > 0,
    );
    const date = q.get("date");
    const day = date ? parseDay(date) : dates[0];
    return ok({
      date: day ? isoDay(day) : null,
      date_ts: day ?? null,
      master_id: staffId,
      service_ids: ids,
      min_duration: duration,
      slots: day && dates.includes(day) ? workingSlots(clinic, staffId, day, duration) : [],
      available_dates: dates.map(isoDay),
    } satisfies Availability);
  }
  return fail(404, "not_found");
}

function relates(clinic: ClinicData, doctorId: number, patientId: number) {
  return clinic.journal.some((r) => r.master_id === doctorId && r.patient_id === patientId);
}

export async function mockRequest(method: string, rawPath: string, body: unknown, token: string | null): Promise<Raw> {
  await new Promise((resolve) => setTimeout(resolve, 250));
  const url = new URL(rawPath, "http://demo");
  const path = url.pathname;
  const q = url.searchParams;
  const input = (body ?? {}) as Record<string, unknown>;

  if (path === "/api/clinics") return ok(data.map((d) => d.clinic));
  if (path === "/api/auth/showcase" && method === "GET") return ok([]);
  const publicMatch = path.match(/^\/api\/public\/([^/]+)\/(.+)$/);
  if (publicMatch) {
    const clinic = data.find((d) => d.clinic.id === publicMatch[1]);
    return clinic ? publicRoute(clinic, publicMatch[2], q) : fail(404, "unknown_clinic");
  }
  if (path === "/api/auth/login" && method === "POST") {
    const clinic = data.find((d) => d.clinic.id === input.clinic);
    if (!clinic) return fail(404, "unknown_clinic");
    if (!String(input.password ?? "")) return fail(401, "invalid_credentials");
    if (input.role === "manager")
      return String(input.login).trim().toLowerCase() === "director"
        ? ok(sessionFor({ clinic, role: "manager", personId: 0, name: MANAGER_NAME, branchId: null }))
        : fail(401, "invalid_credentials");
    if (input.role === "doctor") {
      const user = clinic.users.find((u) => u.username === String(input.login).trim().toLowerCase());
      return user
        ? ok(sessionFor({ clinic, role: "doctor", personId: user.id, name: user.fullname, branchId: null }))
        : fail(401, "invalid_credentials");
    }
    const phone = normalizePhone(String(input.login));
    const known = registered.get(`${clinic.clinic.id}:${phone}`);
    if (known) return ok(sessionFor(known));
    const patient = clinic.patients.find((p) => normalizePhone(p.phone ?? "") === phone);
    return patient
      ? ok(
          sessionFor({ clinic, role: "patient", personId: patient.id, name: patient.fio, branchId: patient.branch_id }),
        )
      : fail(401, "invalid_credentials");
  }
  if (path === "/api/auth/register" && method === "POST") {
    const clinic = data.find((d) => d.clinic.id === input.clinic);
    if (!clinic) return fail(404, "unknown_clinic");
    const phone = normalizePhone(String(input.phone));
    if (!/^7\d{10}$/.test(phone)) return fail(400, "invalid_phone");
    if (iinProblem(String(input.iin))) return fail(400, "invalid_iin");
    if (!dobMatchesIin(String(input.iin), String(input.dob))) return fail(400, "invalid_dob");
    if (
      registered.has(`${clinic.clinic.id}:${phone}`) ||
      clinic.patients.some((p) => normalizePhone(p.phone ?? "") === phone)
    )
      return fail(409, "account_exists");
    if (clinic.patients.some((p) => p.iin === input.iin)) return fail(409, "patient_known");
    const fio = String(input.fio).trim().replace(/\s+/g, " ");
    const patient: Patient = {
      id: nextId++,
      branch_id: Number(input.branch_id),
      fio,
      dob: String(input.dob).split("-").reverse().join("."),
      sex: Number(input.sex),
      phone: `+${phone}`,
      iin: String(input.iin),
      online_access: 1,
    };
    clinic.patients.push(patient);
    const created = booking(clinic, input, patient.id);
    if (created.status !== 200) {
      clinic.patients.pop();
      return created;
    }
    const user: DemoUser = { clinic, role: "patient", personId: patient.id, name: fio, branchId: patient.branch_id };
    registered.set(`${clinic.clinic.id}:${phone}`, user);
    return ok({
      ...sessionFor(user),
      password: "Demo" + Math.random().toString(36).slice(2, 8),
      appointment: created.body,
    });
  }

  const user = fromToken(token);
  if (!user) return fail(401, "unauthorized");
  const { clinic } = user;
  if (path === "/api/auth/logout") return ok({ ok: true });
  if (path === "/api/auth/me") return ok(sessionFor(user).user);
  if (path === "/api/dir/services") return ok(clinic.services);
  if (path === "/api/dir/staff") return ok(clinic.users.map((u) => ({ id: u.id, fullname: u.fullname })));
  if (/^\/api\/(me|doctor|manager)\/chats(\/\d+)?$/.test(path)) {
    if (method !== "POST") return ok([]);
    const at = Math.floor(Date.now() / 1000);
    const author = user.role === "patient" ? "patient" : "staff";
    return ok({ id: at, author, author_name: user.name, text: String(input.text ?? ""), at });
  }

  if (path.startsWith("/api/manager/")) {
    if (user.role !== "manager") return fail(403, "forbidden");
    return managerRoute(clinic, path, q);
  }
  if (user.role === "manager") return path === "/api/notifications" ? ok([]) : fail(403, "forbidden");

  if (path === "/api/notifications")
    return ok(
      user.role === "patient"
        ? notes.filter((n) => n.patient_id === user.personId)
        : notes
            .filter((n) => n.master_id === user.personId)
            .map((n) => ({ ...n, fio: clinic.patients.find((p) => p.id === n.patient_id)?.fio ?? null })),
    );

  if (path.startsWith("/api/me/")) {
    if (user.role !== "patient") return fail(403, "forbidden");
    const me = user.personId;
    if (path === "/api/me/visits") return ok(clinic.journal.filter((r) => r.patient_id === me));
    if (path === "/api/me/access") return ok([]);
    if (path === "/api/me/seeings") return ok(clinic.seeings.filter((s) => s.patient_id === me));
    if (path === "/api/me/labs") return ok({ results: false, items: [] });
    if (path === "/api/me/payments") return ok(clinic.payments.filter((p) => p.client_id === me));
    if (path === "/api/me/checks") return ok(clinic.checks.filter((c) => c.patient_id === me));
    if (path === "/api/me/appointments" && method === "POST") return booking(clinic, input, me);
    const confirm = path.match(/^\/api\/me\/appointments\/(\d+)\/confirm$/);
    if (confirm && method === "POST") {
      const record = clinic.journal.find((r) => r.id === Number(confirm[1]) && r.patient_id === me);
      if (!record) return fail(404, "not_found");
      record.confirmed = true;
      return ok({ ok: true });
    }
    const move = path.match(/^\/api\/me\/appointments\/(\d+)\/move$/);
    if (move && method === "POST") {
      const record = clinic.journal.find((r) => r.id === Number(move[1]) && r.patient_id === me);
      if (!record) return fail(404, "not_found");
      const day = parseDay(String(input.day));
      const duration = record.timeto - record.timefrom;
      const slot = workingSlots(clinic, record.master_id, day, duration).find((s) => s.from_time === input.time_from);
      if (!slot) return fail(409, "slot_taken");
      Object.assign(record, { day, timefrom: slot.from, timeto: slot.to, confirmed: false });
      note("moved", record);
      return ok({ id: record.id });
    }
    if (path === "/api/me/offers") return ok([]);
    const wait = path.match(/^\/api\/me\/appointments\/(\d+)\/wait$/);
    if (wait) {
      const record = clinic.journal.find((r) => r.id === Number(wait[1]) && r.patient_id === me);
      if (!record) return fail(404, "not_found");
      record.waiting = method === "POST";
      return ok({ ok: true });
    }
    const cancel = path.match(/^\/api\/me\/appointments\/(\d+)$/);
    if (cancel && method === "DELETE") {
      const record = clinic.journal.find((r) => r.id === Number(cancel[1]) && r.patient_id === me);
      if (!record) return fail(404, "not_found");
      record.rec_status = 0;
      note("cancelled", record);
      return ok({
        id: record.id,
        status: 0,
        calling_res: null,
        comment: "Отменено пациентом в приложении MyDoc",
        cancelled_at: new Date().toISOString().slice(0, 19).replace("T", " "),
      });
    }
  }

  if (path.startsWith("/api/doctor/")) {
    if (user.role !== "doctor") return fail(403, "forbidden");
    const me = user.personId;
    if (path === "/api/doctor/schedule") {
      const day = parseDay(q.get("day") ?? isoDay(today));
      const records = clinic.journal
        .filter((r) => r.master_id === me && r.day === day && r.rec_status === 1)
        .sort((a, b) => a.timefrom - b.timefrom);
      const weekday = new Date((day + ALMATY_OFFSET) * 1000).getUTCDay();
      const worktime: WorkTime[] =
        weekday === 0
          ? []
          : [
              {
                id: 1,
                branch_id: clinic.branches[0].id,
                day,
                time_from: 9 * 3600,
                time_to: 18 * 3600,
                user_id: 0,
                doc_id: me,
              },
            ];
      return ok({
        records,
        worktime,
        elsewhere: busyElsewhere(clinic, me, day),
        linked: linkedClinics(clinic, me).map((other) => other.clinic.name),
        travel: TRAVEL,
      });
    }
    if (path === "/api/doctor/patients")
      return ok(
        clinic.patients
          .filter((p) => relates(clinic, me, p.id))
          .map((p) => ({
            id: p.id,
            fio: p.fio,
            day: Math.max(
              ...clinic.journal.filter((r) => r.master_id === me && r.patient_id === p.id).map((r) => r.day),
            ),
          }))
          .sort((a, b) => b.day - a.day),
      );
    const protocolMatch = path.match(/^\/api\/doctor\/(patients\/(\d+)\/protocols|protocols\/(\d+))$/);
    if (protocolMatch && method === "POST") {
      const details = (input.sections as { name: string; text: string }[])
        .filter((s) => s.text.trim())
        .map((s, i) => ({ detail_id: i + 1, group_num: i + 1, group_name: s.name, data: s.text.trim() }));
      if (details.length === 0) return fail(400, "invalid_protocol");
      if (protocolMatch[3]) {
        const seeing = clinic.seeings.find((s) => s.id === Number(protocolMatch[3]) && s.local && s.user_id === me);
        if (!seeing) return fail(404, "not_found");
        seeing.details = details;
        return ok(seeing);
      }
      const patientId = Number(protocolMatch[2]);
      if (!relates(clinic, me, patientId)) return fail(403, "forbidden");
      const seeing: Seeing = {
        id: nextId++,
        patient_id: patientId,
        user_id: me,
        create_date: Math.floor(Date.now() / 1000),
        status: 1,
        branch_id: 0,
        local: true,
        details,
      };
      clinic.seeings.push(seeing);
      return ok(seeing);
    }
    const passwordMatch = path.match(/^\/api\/doctor\/patients\/(\d+)\/password$/);
    if (passwordMatch && method === "POST") {
      const patient = clinic.patients.find((p) => p.id === Number(passwordMatch[1]) && relates(clinic, me, p.id));
      return patient
        ? ok({ login: normalizePhone(patient.phone ?? ""), password: "demo1234" })
        : fail(403, "forbidden");
    }
    const patientMatch = path.match(/^\/api\/doctor\/patients\/(\d+)(\/visits|\/seeings|\/labs)?$/);
    if (patientMatch) {
      const id = Number(patientMatch[1]);
      if (!relates(clinic, me, id)) return fail(403, "forbidden");
      if (patientMatch[2] === "/visits") return ok(clinic.journal.filter((r) => r.patient_id === id));
      if (patientMatch[2] === "/seeings") return ok(clinic.seeings.filter((s) => s.patient_id === id));
      if (patientMatch[2] === "/labs") return ok({ results: false, items: [] });
      const patient = clinic.patients.find((p) => p.id === id);
      return patient ? ok(patient) : fail(404, "not_found");
    }
  }
  return fail(404, "not_found");
}
