import type { ReactNode } from "react";
import { Avatar, Badge, Box, Card, CardActionArea, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { ChatThread } from "../../../shared/api/types";
import { formatDate, formatTime, initials } from "../../../shared/lib/format";

export type ChatContact = { thread: ChatThread; title: string; subtitle?: string; icon?: ReactNode };

function when(at: number, language: string) {
  const sameDay = new Date(at * 1000).toDateString() === new Date().toDateString();
  return sameDay ? formatTime(at, language) : formatDate(at, language, false);
}

export function ChatList({ contacts, onOpen }: { contacts: ChatContact[]; onOpen: (thread: ChatThread) => void }) {
  const { t, i18n } = useTranslation();
  return (
    <Stack spacing={1.25}>
      {contacts.map(({ thread, title, subtitle, icon }) => (
        <Card key={`${thread.patient_id}:${thread.doctor_id}`}>
          <CardActionArea
            onClick={() => onOpen(thread)}
            sx={{ p: 1.75, display: "flex", gap: 1.5, alignItems: "center" }}
          >
            <Badge color="error" badgeContent={thread.unread} overlap="circular">
              <Avatar sx={{ width: 46, height: 46, bgcolor: "primary.light", color: "primary.main", fontWeight: 700 }}>
                {icon ?? initials(title)}
              </Avatar>
            </Badge>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "baseline" }}>
                <Typography sx={{ fontWeight: 650, flex: 1, minWidth: 0 }} noWrap>
                  {title}
                </Typography>
                {thread.last && (
                  <Typography variant="caption" color="text.secondary" sx={{ flex: "none" }}>
                    {when(thread.last.at, i18n.language)}
                  </Typography>
                )}
              </Stack>
              <Typography
                variant="body2"
                color={thread.unread > 0 ? "text.primary" : "text.secondary"}
                sx={{ fontWeight: thread.unread > 0 ? 600 : 400 }}
                noWrap
              >
                {thread.last ? thread.last.text : (subtitle ?? t("chat.start"))}
              </Typography>
            </Box>
          </CardActionArea>
        </Card>
      ))}
    </Stack>
  );
}

export function unreadTotal(threads?: ChatThread[]) {
  return (threads ?? []).reduce((sum, thread) => sum + thread.unread, 0);
}
