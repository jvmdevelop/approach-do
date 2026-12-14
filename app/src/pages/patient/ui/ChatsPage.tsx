import { useState } from "react";
import { Typography } from "@mui/material";
import LocalHospitalOutlinedIcon from "@mui/icons-material/LocalHospitalOutlined";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { ChatThread } from "../../../shared/api/types";
import { ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { useStaff } from "../../../entities/clinic/model/directory";
import { ChatList, type ChatContact } from "../../../features/chat/ui/ChatList";
import { ChatScreen } from "../../../features/chat/ui/ChatScreen";
import type { Threads } from "../../../features/chat/model/useThreads";

const DESK = 0;

export function ChatsPage({ threads }: { threads: Threads }) {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const staff = useStaff(session.clinic.id);
  const [open, setOpen] = useState<ChatThread | null>(null);

  const contact = (thread: ChatThread): ChatContact =>
    thread.doctor_id === DESK
      ? {
          thread,
          title: session.clinic.name,
          subtitle: t("chat.desk"),
          icon: <LocalHospitalOutlinedIcon />,
        }
      : {
          thread,
          title: staff.get(thread.doctor_id)?.fullname ?? `#${thread.doctor_id}`,
          subtitle: staff.get(thread.doctor_id)?.position || t("chat.doctor"),
        };

  const contacts = [...(threads.data ?? [])]
    .sort(
      (a, b) =>
        (b.last?.id ?? 0) - (a.last?.id ?? 0) ||
        Number(b.doctor_id === DESK) - Number(a.doctor_id === DESK) ||
        a.doctor_id - b.doctor_id,
    )
    .map(contact);

  const current = open ? contact(open) : null;

  return (
    <>
      {open && current && (
        <ChatScreen
          title={current.title}
          subtitle={current.subtitle}
          mine="patient"
          showAuthor={open.doctor_id === DESK}
          note={t(open.doctor_id === DESK ? "chat.deskNote" : "chat.doctorNote")}
          load={(after) => api.chat(open.doctor_id, after)}
          send={(text) => api.sendChat(open.doctor_id, text)}
          onClose={() => {
            setOpen(null);
            threads.reload();
          }}
        />
      )}
      <SectionTitle>{t("nav.chats")}</SectionTitle>
      <Typography variant="body2" color="text.secondary" sx={{ mt: -0.5, mb: 1.5 }}>
        {t("chat.patientHint")}
      </Typography>
      {threads.error && !threads.data ? (
        <ErrorState error={threads.error} onRetry={threads.reload} />
      ) : !threads.data ? (
        <LoadingList rows={2} />
      ) : (
        <ChatList contacts={contacts} onOpen={setOpen} />
      )}
    </>
  );
}
