import { useState } from "react";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import PeopleAltOutlinedIcon from "@mui/icons-material/PeopleAltOutlined";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { almatyToday } from "../../../shared/lib/format";
import { SchedulePage } from "./SchedulePage";
import { PatientsPage } from "./PatientsPage";
import { PatientCardPage } from "./PatientCardPage";

type DoctorTab = "schedule" | "patients";

export function DoctorApp() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<DoctorTab>("schedule");
  const [day, setDay] = useState(almatyToday);
  const [search, setSearch] = useState("");
  const [patientId, setPatientId] = useState<number | null>(null);
  const tabs: Tab<DoctorTab>[] = [
    { key: "schedule", label: t("nav.schedule"), icon: <CalendarMonthOutlinedIcon /> },
    { key: "patients", label: t("nav.patients"), icon: <PeopleAltOutlinedIcon /> },
  ];

  function openTab(next: DoctorTab) {
    setPatientId(null);
    setTab(next);
  }

  return (
    <AppShell tabs={tabs} active={tab} onChange={openTab}>
      {patientId !== null ? (
        <PatientCardPage patientId={patientId} onBack={() => setPatientId(null)} />
      ) : tab === "schedule" ? (
        <SchedulePage day={day} onDayChange={setDay} onOpenPatient={setPatientId} />
      ) : (
        <PatientsPage search={search} onSearch={setSearch} onOpenPatient={setPatientId} />
      )}
    </AppShell>
  );
}
