import { useState } from "react";
import EventNoteOutlinedIcon from "@mui/icons-material/EventNoteOutlined";
import AddCircleOutlineRoundedIcon from "@mui/icons-material/AddCircleOutlineRounded";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { BookingWizard } from "../../../features/booking/ui/BookingWizard";
import { api } from "../../../shared/api/gateway";
import { useActiveSession } from "../../../entities/session/model/session";
import { VisitsPage } from "./VisitsPage";
import { SeeingsPage } from "./SeeingsPage";
import { PaymentsPage } from "./PaymentsPage";

type PatientTab = "visits" | "book" | "seeings" | "payments";

export function PatientApp() {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const [tab, setTab] = useState<PatientTab>("visits");
  const tabs: Tab<PatientTab>[] = [
    { key: "visits", label: t("nav.visits"), icon: <EventNoteOutlinedIcon /> },
    { key: "book", label: t("nav.book"), icon: <AddCircleOutlineRoundedIcon /> },
    { key: "seeings", label: t("nav.seeings"), icon: <DescriptionOutlinedIcon /> },
    { key: "payments", label: t("nav.payments"), icon: <AccountBalanceWalletOutlinedIcon /> },
  ];

  return (
    <AppShell tabs={tabs} active={tab} onChange={setTab}>
      {tab === "visits" && <VisitsPage onBook={() => setTab("book")} />}
      {tab === "book" && (
        <BookingWizard
          clinic={session.clinic.id}
          branchId={session.branchId}
          book={api.book}
          onDone={() => setTab("visits")}
        />
      )}
      {tab === "seeings" && <SeeingsPage />}
      {tab === "payments" && <PaymentsPage />}
    </AppShell>
  );
}
