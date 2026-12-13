import { useState } from "react";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import MedicalServicesOutlinedIcon from "@mui/icons-material/MedicalServicesOutlined";
import ManageSearchOutlinedIcon from "@mui/icons-material/ManageSearchOutlined";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import { Badge } from "@mui/material";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { almatyToday } from "../../../shared/lib/format";
import { PulsePage } from "./PulsePage";
import { DoctorsPage } from "./DoctorsPage";
import { AuditPage } from "./AuditPage";
import { api } from "../../../shared/api/gateway";
import { useActiveSession } from "../../../entities/session/model/session";
import { useThreads } from "../../../features/chat/model/useThreads";
import { unreadTotal } from "../../../features/chat/ui/ChatList";
import { StaffChats } from "../../../features/chat/ui/StaffChats";

type ManagerTab = "pulse" | "doctors" | "chats" | "audit";

export function ManagerApp() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ManagerTab>("pulse");
  const [day, setDay] = useState(almatyToday);
  const [branchId, setBranchId] = useState<number | undefined>(undefined);
  const { session } = useActiveSession();
  const threads = useThreads(`${session.clinic.id}:chats:desk`, api.deskChats);
  const tabs: Tab<ManagerTab>[] = [
    { key: "pulse", label: t("nav.pulse"), icon: <InsightsOutlinedIcon /> },
    { key: "doctors", label: t("nav.doctors"), icon: <MedicalServicesOutlinedIcon /> },
    {
      key: "chats",
      label: t("nav.chats"),
      icon: (
        <Badge color="error" badgeContent={unreadTotal(threads.data)}>
          <ChatBubbleOutlineRoundedIcon />
        </Badge>
      ),
    },
    { key: "audit", label: t("nav.audit"), icon: <ManageSearchOutlinedIcon /> },
  ];
  const filters = { day, onDayChange: setDay, branchId, onBranchChange: setBranchId };

  return (
    <AppShell tabs={tabs} active={tab} onChange={setTab}>
      {tab === "pulse" ? (
        <PulsePage {...filters} onOpenDoctors={() => setTab("doctors")} />
      ) : tab === "doctors" ? (
        <DoctorsPage {...filters} />
      ) : tab === "chats" ? (
        <StaffChats threads={threads} empty={t("chat.deskEmpty")} load={api.deskChat} send={api.sendDeskChat} />
      ) : (
        <AuditPage />
      )}
    </AppShell>
  );
}
