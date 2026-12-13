import { useState } from "react";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import PeopleAltOutlinedIcon from "@mui/icons-material/PeopleAltOutlined";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import { Badge } from "@mui/material";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { almatyToday } from "../../../shared/lib/format";
import { SchedulePage } from "./SchedulePage";
import { PatientsPage } from "./PatientsPage";
import { PatientCardPage } from "./PatientCardPage";
import { api } from "../../../shared/api/gateway";
import { useActiveSession } from "../../../entities/session/model/session";
import { useThreads } from "../../../features/chat/model/useThreads";
import { unreadTotal } from "../../../features/chat/ui/ChatList";
import { StaffChats } from "../../../features/chat/ui/StaffChats";

type DoctorTab = "schedule" | "patients" | "chats";

export function DoctorApp() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<DoctorTab>("schedule");
  const [day, setDay] = useState(almatyToday);
  const [search, setSearch] = useState("");
  const [patientId, setPatientId] = useState<number | null>(null);
  const { session } = useActiveSession();
  const threads = useThreads(`${session.clinic.id}:chats:doctor:${session.personId}`, api.doctorChats);
  const tabs: Tab<DoctorTab>[] = [
    { key: "schedule", label: t("nav.schedule"), icon: <CalendarMonthOutlinedIcon /> },
    { key: "patients", label: t("nav.patients"), icon: <PeopleAltOutlinedIcon /> },
    {
      key: "chats",
      label: t("nav.chats"),
      icon: (
        <Badge color="error" badgeContent={unreadTotal(threads.data)}>
          <ChatBubbleOutlineRoundedIcon />
        </Badge>
      ),
    },
  ];

  function openTab(next: DoctorTab) {
    setPatientId(null);
    setTab(next);
  }

  return (
    <AppShell tabs={tabs} active={tab} onChange={openTab}>
      {patientId !== null ? (
        <PatientCardPage patientId={patientId} onBack={() => setPatientId(null)} onChatClosed={threads.reload} />
      ) : tab === "chats" ? (
        <StaffChats threads={threads} empty={t("chat.doctorEmpty")} load={api.doctorChat} send={api.sendDoctorChat} />
      ) : tab === "schedule" ? (
        <SchedulePage day={day} onDayChange={setDay} onOpenPatient={setPatientId} />
      ) : (
        <PatientsPage search={search} onSearch={setSearch} onOpenPatient={setPatientId} />
      )}
    </AppShell>
  );
}
