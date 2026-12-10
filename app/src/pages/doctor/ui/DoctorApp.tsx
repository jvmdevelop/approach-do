import { useState } from "react";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { almatyToday } from "../../../shared/lib/format";
import { SchedulePage } from "./SchedulePage";
import { PatientCardPage } from "./PatientCardPage";

export function DoctorApp() {
  const { t } = useTranslation();
  const [day, setDay] = useState(almatyToday);
  const [patientId, setPatientId] = useState<number | null>(null);
  const tabs: Tab<"schedule">[] = [{ key: "schedule", label: t("nav.schedule"), icon: <CalendarMonthOutlinedIcon /> }];

  return (
    <AppShell tabs={tabs} active="schedule" onChange={() => setPatientId(null)}>
      {patientId === null ? (
        <SchedulePage day={day} onDayChange={setDay} onOpenPatient={setPatientId} />
      ) : (
        <PatientCardPage patientId={patientId} onBack={() => setPatientId(null)} />
      )}
    </AppShell>
  );
}
