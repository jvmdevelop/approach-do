import { useState } from "react";
import { Box, Button, ButtonBase, Drawer, IconButton, Stack, Typography, alpha } from "@mui/material";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import { useTranslation } from "react-i18next";
import { almatyToday } from "../../../shared/lib/format";
import {
  DAY,
  dayOfMonth,
  isWeekend,
  monthGrid,
  monthOf,
  monthTitle,
  weekDays,
  weekdayLabels,
  weekdayShort,
} from "../../../shared/lib/calendar";

type Props = { day: number; onChange: (day: number) => void };

export function DateNavigator({ day, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const today = almatyToday();
  const [pickerOpen, setPickerOpen] = useState(false);
  const { year, month } = monthOf(day);
  const days = weekDays(day);

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: "center", gap: 0.5, mb: 1.25 }}>
        <ButtonBase
          onClick={() => setPickerOpen(true)}
          sx={{ borderRadius: 2, px: 1, py: 0.5, ml: -1, gap: 0.25 }}
          aria-label={t("doctor.pickDate")}
        >
          <Typography sx={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.02em" }}>
            {monthTitle(year, month, i18n.language)}
          </Typography>
          <ExpandMoreRoundedIcon sx={{ color: "text.secondary" }} />
        </ButtonBase>
        <Box sx={{ flex: 1 }} />
        {day !== today && (
          <Button
            size="small"
            variant="outlined"
            onClick={() => onChange(today)}
            sx={{ borderRadius: 2, minWidth: 0, px: 1.25, mr: 0.5 }}
          >
            {t("common.today")}
          </Button>
        )}
        <IconButton size="small" onClick={() => onChange(day - 7 * DAY)} aria-label={t("doctor.prevWeek")}>
          <ChevronLeftRoundedIcon />
        </IconButton>
        <IconButton size="small" onClick={() => onChange(day + 7 * DAY)} aria-label={t("doctor.nextWeek")}>
          <ChevronRightRoundedIcon />
        </IconButton>
      </Stack>

      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 0.75 }}>
        {days.map((d) => {
          const selected = d === day;
          const isToday = d === today;
          const past = d < today;
          return (
            <ButtonBase
              key={d}
              onClick={() => onChange(d)}
              aria-pressed={selected}
              sx={{
                flexDirection: "column",
                py: 1,
                borderRadius: 3,
                gap: 0.25,
                position: "relative",
                bgcolor: selected ? "primary.main" : "transparent",
                color: selected ? "primary.contrastText" : past ? "text.disabled" : "text.primary",
                transition: "background .15s",
                "&:hover": { bgcolor: selected ? "primary.main" : "action.hover" },
              }}
            >
              <Typography
                sx={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  textTransform: "capitalize",
                  color: selected ? "inherit" : isWeekend(d) ? "error.main" : "text.secondary",
                  opacity: selected ? 0.85 : past ? 0.6 : 1,
                }}
              >
                {weekdayShort(d, i18n.language)}
              </Typography>
              <Typography sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.2 }}>{dayOfMonth(d)}</Typography>
              <Box
                sx={{
                  width: 5,
                  height: 5,
                  borderRadius: "50%",
                  bgcolor: isToday ? (selected ? "primary.contrastText" : "primary.main") : "transparent",
                }}
              />
            </ButtonBase>
          );
        })}
      </Box>

      <MonthPicker
        open={pickerOpen}
        value={day}
        onClose={() => setPickerOpen(false)}
        onSelect={(d) => {
          onChange(d);
          setPickerOpen(false);
        }}
      />
    </Box>
  );
}

function MonthPicker({
  open,
  value,
  onClose,
  onSelect,
}: {
  open: boolean;
  value: number;
  onClose: () => void;
  onSelect: (day: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const today = almatyToday();
  const [view, setView] = useState(() => monthOf(value));
  const cells = monthGrid(view.year, view.month);
  const shift = (delta: number) =>
    setView(({ year, month }) => {
      const next = month + delta;
      return { year: year + Math.floor(next / 12), month: ((next % 12) + 12) % 12 };
    });

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        transition: { onEnter: () => setView(monthOf(value)) },
        paper: {
          sx: {
            borderRadius: "20px 20px 0 0",
            maxWidth: 480,
            mx: "auto",
            pb: "calc(16px + env(safe-area-inset-bottom))",
          },
        },
      }}
    >
      <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.25 }} />
      <Box sx={{ px: 2, pt: 1.5 }}>
        <Stack direction="row" sx={{ alignItems: "center", mb: 1 }}>
          <IconButton onClick={() => shift(-1)} aria-label="‹">
            <ChevronLeftRoundedIcon />
          </IconButton>
          <Typography sx={{ flex: 1, textAlign: "center", fontWeight: 700, fontSize: 17 }}>
            {monthTitle(view.year, view.month, i18n.language)}
          </Typography>
          <IconButton onClick={() => shift(1)} aria-label="›">
            <ChevronRightRoundedIcon />
          </IconButton>
        </Stack>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 0.5 }}>
          {weekdayLabels(i18n.language).map((label, i) => (
            <Typography
              key={label}
              sx={{
                textAlign: "center",
                fontSize: 12,
                fontWeight: 600,
                py: 0.5,
                textTransform: "capitalize",
                color: i >= 5 ? "error.main" : "text.secondary",
              }}
            >
              {label}
            </Typography>
          ))}
          {cells.map((d) => {
            const inMonth = monthOf(d).month === view.month;
            const selected = d === value;
            const isToday = d === today;
            return (
              <ButtonBase
                key={d}
                onClick={() => onSelect(d)}
                sx={{
                  aspectRatio: "1",
                  borderRadius: "50%",
                  fontSize: 15,
                  fontWeight: selected || isToday ? 700 : 500,
                  color: selected
                    ? "primary.contrastText"
                    : isToday
                      ? "primary.main"
                      : inMonth
                        ? "text.primary"
                        : "text.disabled",
                  bgcolor: selected
                    ? "primary.main"
                    : isToday
                      ? (theme) => alpha(theme.palette.primary.main, 0.12)
                      : "transparent",
                  "&:hover": { bgcolor: selected ? "primary.main" : "action.hover" },
                }}
              >
                {dayOfMonth(d)}
              </ButtonBase>
            );
          })}
        </Box>
        <Button fullWidth onClick={() => onSelect(today)} sx={{ mt: 1.5 }}>
          {t("common.today")}
        </Button>
      </Box>
    </Drawer>
  );
}
