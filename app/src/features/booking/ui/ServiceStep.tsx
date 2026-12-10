import { useMemo } from "react";
import { Box, Button, Card, CardActionArea, Chip, InputAdornment, Stack, TextField, Typography } from "@mui/material";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { useTranslation } from "react-i18next";
import type { BookingService, BookingServices } from "../../../shared/api/types";
import { formatMoney } from "../../../shared/lib/format";
import type { ResourceState } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";
import { NO_FILTER, filterGroups, groupServices, type ServiceFilter } from "../model/catalog";

const SEARCH_FROM = 7;

type ServiceStepProps = {
  services: ResourceState<BookingServices>;
  filter: ServiceFilter;
  onFilter: (filter: ServiceFilter) => void;
  onSelect: (service: BookingService) => void;
};

export function ServiceStep({ services, filter, onFilter, onSelect }: ServiceStepProps) {
  const { t, i18n } = useTranslation();
  const grouped = useMemo(() => (services.data ? groupServices(services.data) : []), [services.data]);
  const visible = filterGroups(grouped, filter);

  return (
    <>
      {services.data && services.data.services.length >= SEARCH_FROM && (
        <TextField
          fullWidth
          size="small"
          type="search"
          value={filter.search}
          onChange={(event) => onFilter({ ...filter, search: event.target.value })}
          placeholder={t("booking.search")}
          sx={{ mb: 1.5 }}
          slotProps={{
            htmlInput: { "aria-label": t("booking.search"), enterKeyHint: "search" },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
        />
      )}
      {grouped.length > 1 && (
        <Stack
          direction="row"
          spacing={1}
          sx={{ overflowX: "auto", pb: 1, mb: 1, mx: -2, px: 2, scrollbarWidth: "none" }}
        >
          {[
            { id: null, name: t("booking.all") },
            ...grouped.map((group) => group.category).filter((category) => category.name),
          ].map((category) => (
            <Chip
              key={category.id ?? "all"}
              clickable
              label={category.name}
              color={filter.categoryId === category.id ? "primary" : "default"}
              variant={filter.categoryId === category.id ? "filled" : "outlined"}
              aria-pressed={filter.categoryId === category.id}
              onClick={() => onFilter({ ...filter, categoryId: category.id })}
              sx={{ height: 40, flex: "none" }}
            />
          ))}
        </Stack>
      )}
      {services.error ? (
        <ErrorState error={services.error} onRetry={services.reload} />
      ) : !services.data ? (
        <LoadingList rows={4} height={64} />
      ) : grouped.length === 0 ? (
        <EmptyState text={t("booking.noServices")} />
      ) : visible.length === 0 ? (
        <EmptyState
          text={t("booking.notFound")}
          action={
            <Button size="small" onClick={() => onFilter(NO_FILTER)}>
              {t("booking.showAll")}
            </Button>
          }
        />
      ) : (
        <Stack spacing={2.5}>
          {visible.map(({ category, items }) => (
            <Box key={category.id}>
              {category.name && (
                <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: ".06em" }}>
                  {category.name}
                </Typography>
              )}
              <Stack spacing={1}>
                {items.map((item) => (
                  <Card key={item.id}>
                    <CardActionArea
                      onClick={() => onSelect(item)}
                      sx={{ p: 1.75, display: "flex", gap: 1.5, justifyContent: "space-between" }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 600 }}>{item.name}</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {t("common.minutes", { count: Math.round(item.duration / 60) })} ·{" "}
                          {item.minCost !== item.maxCost
                            ? t("booking.from", { price: formatMoney(item.minCost, i18n.language) })
                            : formatMoney(item.cost, i18n.language)}
                        </Typography>
                      </Box>
                      <ChevronRightRoundedIcon color="action" />
                    </CardActionArea>
                  </Card>
                ))}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}
    </>
  );
}
