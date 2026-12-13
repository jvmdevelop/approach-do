import { useState } from "react";
import EventNoteOutlinedIcon from "@mui/icons-material/EventNoteOutlined";
import AddCircleOutlineRoundedIcon from "@mui/icons-material/AddCircleOutlineRounded";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import { Badge } from "@mui/material";
import { useTranslation } from "react-i18next";
import { AppShell, type Tab } from "../../../widgets/app-shell/AppShell";
import { BookingWizard, type BookingPreset } from "../../../features/booking/ui/BookingWizard";
import { api } from "../../../shared/api/gateway";
import { useActiveSession } from "../../../entities/session/model/session";
import { VisitsPage } from "./VisitsPage";
import { SeeingsPage } from "./SeeingsPage";
import { PaymentsPage } from "./PaymentsPage";
import { ChatsPage } from "./ChatsPage";
import { useThreads } from "../../../features/chat/model/useThreads";
import { unreadTotal } from "../../../features/chat/ui/ChatList";

type PatientTab = "visits" | "book" | "chats" | "seeings" | "payments";

export function PatientApp() {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const [tab, setTab] = useState<PatientTab>("visits");
  const [preset, setPreset] = useState<BookingPreset | null>(null);
  const threads = useThreads(`${session.clinic.id}:chats:patient:${session.personId}`, api.chats);
  const tabs: Tab<PatientTab>[] = [
    { key: "visits", label: t("nav.visits"), icon: <EventNoteOutlinedIcon /> },
    { key: "book", label: t("nav.book"), icon: <AddCircleOutlineRoundedIcon /> },
    {
      key: "chats",
      label: t("nav.chats"),
      icon: (
        <Badge color="error" badgeContent={unreadTotal(threads.data)}>
          <ChatBubbleOutlineRoundedIcon />
        </Badge>
      ),
    },
    { key: "seeings", label: t("nav.seeings"), icon: <DescriptionOutlinedIcon /> },
    { key: "payments", label: t("nav.payments"), icon: <AccountBalanceWalletOutlinedIcon /> },
  ];

  function book(next: BookingPreset | null) {
    setPreset(next);
    setTab("book");
  }

  return (
    <AppShell tabs={tabs} active={tab} onChange={(next) => (next === "book" ? book(null) : setTab(next))}>
      {tab === "visits" && <VisitsPage onBook={() => book(null)} onBookAgain={book} />}
      {tab === "book" && (
        <BookingWizard
          clinic={session.clinic.id}
          branchId={session.branchId}
          book={api.book}
          preset={preset}
          onDone={() => setTab("visits")}
        />
      )}
      {tab === "chats" && <ChatsPage threads={threads} />}
      {tab === "seeings" && <SeeingsPage />}
      {tab === "payments" && <PaymentsPage />}
    </AppShell>
  );
}
