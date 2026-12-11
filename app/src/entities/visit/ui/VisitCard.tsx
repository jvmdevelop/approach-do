import { useState, type ReactNode } from "react";
import {
  Box,
  Card,
  CardActionArea,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Stack,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import { useTranslation } from "react-i18next";
import type { JournalRecord } from "../../../shared/api/types";
import { absoluteTime, formatMoney, formatTime } from "../../../shared/lib/format";

type Tone = "neutral" | "primary" | "success" | "error" | "info";

const STATUS_TONE: Record<string, Tone> = {
  "1": "neutral",
  "2": "success",
  "3": "error",
  "4": "primary",
  "5": "info",
  cancelled: "neutral",
  confirmed: "success",
  request: "info",
};

export function visitTotal(record: JournalRecord) {
  return record.details.filter((d) => d.detail_status === 1).reduce((sum, d) => sum + Number(d.cost), 0);
}

export function VisitStatus({ record, inverse = false }: { record: JournalRecord; inverse?: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const key =
    record.rec_status === 0
      ? "cancelled"
      : record.confirmed && [1, 4].includes(record.status)
        ? "confirmed"
        : record.request
          ? "request"
          : String(record.status);
  const tone = STATUS_TONE[key] ?? "neutral";
  const color = tone === "neutral" ? theme.palette.text.secondary : theme.palette[tone].main;
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        px: 1,
        height: 22,
        borderRadius: 1.5,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: inverse ? "#fff" : color,
        bgcolor: inverse ? "rgba(255,255,255,.18)" : alpha(color, 0.1),
      }}
    >
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: "currentColor" }} />
      {t(`status.${key}`, { defaultValue: key })}
    </Box>
  );
}

export type VisitAction = { label: string; icon?: ReactNode; danger?: boolean; onClick: () => void };

type VisitCardProps = {
  record: JournalRecord;
  title: string;
  meta?: string;
  lead?: "date" | "time";
  actions?: VisitAction[];
  footer?: ReactNode;
  onClick?: () => void;
};

function monthShort(ts: number, language: string) {
  const locale = language === "kz" ? "kk-KZ" : language === "en" ? "en-GB" : "ru-RU";
  return new Intl.DateTimeFormat(locale, { timeZone: "Asia/Almaty", month: "short" })
    .format(ts * 1000)
    .replace(".", "");
}

function dayOfMonth(ts: number) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", day: "numeric" }).format(ts * 1000);
}

export function VisitCard({ record, title, meta, lead = "date", actions, footer, onClick }: VisitCardProps) {
  const { i18n } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const cancelled = record.rec_status === 0;
  const from = absoluteTime(record.day, record.timefrom);
  const total = visitTotal(record);

  const content = (
    <Stack direction="row" spacing={1.75} sx={{ p: 1.75, pr: actions?.length ? 1 : 1.75, alignItems: "center" }}>
      <Box
        sx={{
          width: 52,
          height: 56,
          flex: "none",
          borderRadius: 3,
          display: "grid",
          placeContent: "center",
          textAlign: "center",
          bgcolor: cancelled ? "action.hover" : "primary.light",
          color: cancelled ? "text.secondary" : "primary.main",
        }}
      >
        {lead === "date" ? (
          <>
            <Typography sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1 }}>{dayOfMonth(from)}</Typography>
            <Typography sx={{ fontSize: 11.5, fontWeight: 600, mt: 0.25 }}>
              {monthShort(from, i18n.language)}
            </Typography>
          </>
        ) : (
          <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{formatTime(from, i18n.language)}</Typography>
        )}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography noWrap sx={{ fontWeight: 600, fontSize: 15, color: cancelled ? "text.secondary" : "text.primary" }}>
          {title}
        </Typography>
        {meta && (
          <Typography noWrap variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {meta}
          </Typography>
        )}
        <Stack direction="row" spacing={1} sx={{ mt: 0.75, alignItems: "center" }}>
          <VisitStatus record={record} />
          {total > 0 && (
            <Typography variant="body2" sx={{ fontWeight: 600, color: "text.secondary" }}>
              {formatMoney(total, i18n.language)}
            </Typography>
          )}
        </Stack>
      </Box>
      {actions && actions.length > 0 && (
        <IconButton
          aria-label="…"
          onClick={(event) => {
            event.stopPropagation();
            setAnchor(event.currentTarget);
          }}
          sx={{ alignSelf: "flex-start", color: "text.secondary" }}
        >
          <MoreHorizRoundedIcon />
        </IconButton>
      )}
    </Stack>
  );

  return (
    <Card>
      {onClick ? <CardActionArea onClick={onClick}>{content}</CardActionArea> : content}
      {footer}
      {actions && (
        <Menu
          anchorEl={anchor}
          open={Boolean(anchor)}
          onClose={() => setAnchor(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
          transformOrigin={{ vertical: "top", horizontal: "right" }}
        >
          {actions.map((action) => (
            <MenuItem
              key={action.label}
              onClick={() => {
                setAnchor(null);
                action.onClick();
              }}
              sx={{ color: action.danger ? "error.main" : undefined, gap: 1 }}
            >
              {action.icon && (
                <ListItemIcon sx={{ color: "inherit", minWidth: "0 !important" }}>{action.icon}</ListItemIcon>
              )}
              {action.label}
            </MenuItem>
          ))}
        </Menu>
      )}
    </Card>
  );
}
