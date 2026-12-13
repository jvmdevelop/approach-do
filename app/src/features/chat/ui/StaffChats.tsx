import { useState } from "react";
import { Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { ChatMessage, ChatThread } from "../../../shared/api/types";
import { ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import type { Threads } from "../model/useThreads";
import { ChatList } from "./ChatList";
import { ChatScreen } from "./ChatScreen";

type StaffChatsProps = {
  threads: Threads;
  empty: string;
  load: (patientId: number, after: number) => Promise<ChatMessage[]>;
  send: (patientId: number, text: string) => Promise<ChatMessage>;
};

export function StaffChats({ threads, empty, load, send }: StaffChatsProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ChatThread | null>(null);
  const title = (thread: ChatThread) => thread.fio ?? `#${thread.patient_id}`;

  return (
    <>
      {open && (
        <ChatScreen
          title={title(open)}
          subtitle={t("chat.patientCard", { id: open.patient_id })}
          mine="staff"
          load={(after) => load(open.patient_id, after)}
          send={(text) => send(open.patient_id, text)}
          onClose={() => {
            setOpen(null);
            threads.reload();
          }}
        />
      )}
      <SectionTitle>{t("nav.chats")}</SectionTitle>
      {threads.error && !threads.data ? (
        <ErrorState error={threads.error} onRetry={threads.reload} />
      ) : !threads.data ? (
        <LoadingList rows={2} />
      ) : threads.data.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {empty}
        </Typography>
      ) : (
        <ChatList contacts={threads.data.map((thread) => ({ thread, title: title(thread) }))} onOpen={setOpen} />
      )}
    </>
  );
}
