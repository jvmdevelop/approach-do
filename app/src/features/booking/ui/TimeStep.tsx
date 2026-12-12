import { Box, Button, Skeleton, Stack } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { Availability, Slot } from "../../../shared/api/types";
import { formatIsoDate } from "../../../shared/lib/format";
import type { ResourceState } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { groupSlots } from "../model/catalog";

const IDLE = { borderColor: "divider", color: "text.primary", bgcolor: "background.paper" };

type TimeStepProps = {
  availability: ResourceState<Availability>;
  current?: Availability;
  date: string | null;
  slot: Slot | null;
  onDate: (date: string) => void;
  onSlot: (date: string | null, slot: Slot) => void;
  onOtherDoctor?: () => void;
};

export function TimeStep({ availability, current, date, slot, onDate, onSlot, onOtherDoctor }: TimeStepProps) {
  const { t, i18n } = useTranslation();
  const selectedDate = date ?? current?.date ?? null;
  const slotsReady = Boolean(current) && (!date || current?.date === date);

  if (availability.error && !slotsReady) return <ErrorState error={availability.error} onRetry={availability.reload} />;
  if (!current) return <LoadingList rows={3} height={64} />;
  if (current.available_dates.length === 0 && current.slots.length === 0) {
    return (
      <EmptyState
        text={t("booking.noDates")}
        action={
          onOtherDoctor && (
            <Button size="small" variant="outlined" onClick={onOtherDoctor}>
              {t("booking.otherDoctor")}
            </Button>
          )
        }
      />
    );
  }
  const slotGroups = groupSlots(current.slots);

  return (
    <>
      <Stack direction="row" spacing={1} sx={{ overflowX: "auto", pb: 1, mx: -2, px: 2, scrollbarWidth: "none" }}>
        {current.available_dates.map((day) => {
          const selected = day === selectedDate;
          return (
            <Button
              key={day}
              ref={selected ? (node) => node?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}
              variant={selected ? "contained" : "outlined"}
              aria-pressed={selected}
              onClick={() => {
                if (!selected) onDate(day);
              }}
              sx={{
                flex: "none",
                flexDirection: "column",
                minWidth: 72,
                py: 1,
                lineHeight: 1.3,
                ...(selected ? {} : IDLE),
              }}
            >
              <Box component="span" sx={{ fontSize: 12, fontWeight: 500, opacity: 0.8 }}>
                {formatIsoDate(day, i18n.language, { weekday: "short" })}
              </Box>
              <Box component="span" sx={{ whiteSpace: "nowrap" }}>
                {formatIsoDate(day, i18n.language, { day: "numeric", month: "short" })}
              </Box>
            </Button>
          );
        })}
      </Stack>
      {!slotsReady ? (
        <Skeleton variant="rounded" height={160} sx={{ mt: 1.5 }} />
      ) : slotGroups.length === 0 ? (
        <EmptyState text={t("booking.noSlots")} />
      ) : (
        slotGroups.map((part) => (
          <Box key={part.key}>
            <SectionTitle>{t(`booking.${part.key}`)}</SectionTitle>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 1 }}>
              {part.slots.map((item) => {
                const selected = slot?.from === item.from;
                return (
                  <Button
                    key={item.from}
                    variant={selected ? "contained" : "outlined"}
                    aria-pressed={selected}
                    onClick={() => onSlot(current.date, item)}
                    sx={{ minHeight: 48, ...(selected ? {} : IDLE) }}
                  >
                    {item.from_time}
                  </Button>
                );
              })}
            </Box>
          </Box>
        ))
      )}
    </>
  );
}
