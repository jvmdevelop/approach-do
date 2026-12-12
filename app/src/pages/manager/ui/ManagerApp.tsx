import { useState } from "react";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import MedicalServicesOutlinedIcon from "@mui/icons-material/MedicalServicesOutlined";
import ManageSearchOutlinedIcon from "@mui/icons-material/ManageSearchOutlined";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { almatyToday } from "../../../shared/lib/format";
import { PulsePage } from "./PulsePage";
import { DoctorsPage } from "./DoctorsPage";
import { AuditPage } from "./AuditPage";

type ManagerTab = "pulse" | "doctors" | "audit";

export function ManagerApp() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ManagerTab>("pulse");
  const [day, setDay] = useState(almatyToday);
  const [branchId, setBranchId] = useState<number | undefined>(undefined);
  const tabs: Tab<ManagerTab>[] = [
    { key: "pulse", label: t("nav.pulse"), icon: <InsightsOutlinedIcon /> },
    { key: "doctors", label: t("nav.doctors"), icon: <MedicalServicesOutlinedIcon /> },
    { key: "audit", label: t("nav.audit"), icon: <ManageSearchOutlinedIcon /> },
  ];
  const filters = { day, onDayChange: setDay, branchId, onBranchChange: setBranchId };

  return (
    <AppShell tabs={tabs} active={tab} onChange={setTab}>
      {tab === "pulse" ? (
        <PulsePage {...filters} onOpenDoctors={() => setTab("doctors")} />
      ) : tab === "doctors" ? (
        <DoctorsPage {...filters} />
      ) : (
        <AuditPage />
      )}
    </AppShell>
  );
}
