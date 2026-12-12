import { useEffect, useState } from "react";
import { Badge, Box, Drawer, IconButton, Stack, Typography, alpha } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import EventAvailableOutlinedIcon from "@mui/icons-material/EventAvailableOutlined";
import EventBusyOutlinedIcon from "@mui/icons-material/EventBusyOutlined";
import EventRepeatOutlinedIcon from "@mui/icons-material/EventRepeatOutlined";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { NotificationKind } from "../../../shared/api/types";
import { absoluteTime, formatDate, formatTime, shortName } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { useStaffNames } from "../../../entities/clinic/model/directory";

const POLL_MS = 60_000;

const LOOK = {
  created: { icon: EventAvailableOutlinedIcon, color: "success" },
  moved: { icon: EventRepeatOutlinedIcon, color: "primary" },
  cancelled: { icon: EventBusyOutlinedIcon, color: "error" },
} as const satisfies Record<NotificationKind, unknown>;

export function NotificationBell() {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const owner = `${clinic}:${session.role}:${session.personId}`;
  const storageKey = `mydoc.notifications.${owner}`;
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => Number(localStorage.getItem(storageKey) ?? 0));
  const [seenBefore, setSeenBefore] = useState(seen);
  const { data, error, reload } = useResource(`${owner}:notifications`, api.notifications);
  const staff = useStaffNames(clinic);
  const items = data ?? [];
  const newest = items[0]?.id ?? 0;
  const unread = items.filter((item) => item.id > seen).length;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  useEffect(() => {
    if (!open || newest <= seen) return;
    localStorage.setItem(storageKey, String(newest));
    setSeen(newest);
  }, [open, newest, seen, storageKey]);

  function show() {
    setSeenBefore(seen);
    setOpen(true);
    reload();
  }

  return (
    <>
      <IconButton onClick={show} aria-label={t("notifications.title")}>
        <Badge badgeContent={unread} color="error" max={9}>
          <NotificationsNoneRoundedIcon />
        </Badge>
      </IconButton>
      <Drawer
        anchor="bottom"
        open={open}
        onClose={() => setOpen(false)}
        slotProps={{
          paper: {
            sx: {
              borderRadius: "20px 20px 0 0",
              maxWidth: 560,
              mx: "auto",
              maxHeight: "min(78dvh, calc(100dvh - 140px - env(safe-area-inset-top)))",
              display: "flex",
              flexDirection: "column",
            },
          },
        }}
      >
        <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.25, flex: "none" }} />
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            justifyContent: "space-between",
            px: 2.5,
            pt: 1,
            pb: 1,
            flex: "none",
          }}
        >
          <Typography variant="h6" component="h2">
            {t("notifications.title")}
          </Typography>
          <IconButton edge="end" onClick={() => setOpen(false)} aria-label={t("common.back")}>
            <CloseRoundedIcon />
          </IconButton>
        </Stack>
        <Box sx={{ overflowY: "auto", minHeight: 160, px: 2, pb: "calc(16px + env(safe-area-inset-bottom))" }}>
          {error && !data ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data ? (
            <LoadingList />
          ) : items.length === 0 ? (
            <EmptyState text={t("notifications.empty")} />
          ) : (
            <Stack spacing={1}>
              {items.map((item) => {
                const { icon: Icon, color } = LOOK[item.kind];
                const when = absoluteTime(item.day, item.timefrom);
                const who =
                  session.role === "doctor"
                    ? (item.fio ?? t("doctor.loadingPatient", { id: item.patient_id }))
                    : shortName(staff.get(item.master_id ?? 0) ?? "");
                return (
                  <Stack
                    key={item.id}
                    direction="row"
                    sx={{
                      gap: 1.5,
                      p: 1.5,
                      borderRadius: 3,
                      border: 1,
                      borderColor: "divider",
                      bgcolor: (theme) =>
                        item.id > seenBefore ? alpha(theme.palette.primary.main, 0.07) : "background.paper",
                    }}
                  >
                    <Icon color={color} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography sx={{ fontWeight: 650, fontSize: 14.5 }}>
                        {t(`notifications.${item.kind}`)}
                      </Typography>
                      {who && <Typography variant="body2">{who}</Typography>}
                      <Typography variant="body2" color="text.secondary">
                        {formatDate(when, i18n.language)}, {formatTime(when, i18n.language)}
                      </Typography>
                    </Box>
                  </Stack>
                );
              })}
            </Stack>
          )}
        </Box>
      </Drawer>
    </>
  );
}
