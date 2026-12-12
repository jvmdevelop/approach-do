import { Avatar, Card, CardActionArea, InputAdornment, Stack, TextField, Typography } from "@mui/material";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { almatyToday, formatDate, initials } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";

const fold = (text: string) => text.toLowerCase().replace(/ё/g, "е");

export function PatientsPage({
  search,
  onSearch,
  onOpenPatient,
}: {
  search: string;
  onSearch: (search: string) => void;
  onOpenPatient: (patientId: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const patients = useResource(`${session.clinic.id}:patients:${session.personId}`, api.doctorPatients);
  const words = fold(search).split(/\s+/).filter(Boolean);
  const list = (patients.data ?? [])
    .map((patient) => ({ ...patient, name: patient.fio ?? t("doctor.loadingPatient", { id: patient.id }) }))
    .filter((patient) => words.every((word) => fold(patient.name).includes(word)));
  const today = almatyToday();

  return (
    <Stack spacing={2}>
      <TextField
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        placeholder={t("doctor.searchPatient")}
        type="search"
        fullWidth
        slotProps={{
          htmlInput: { "aria-label": t("doctor.searchPatient") },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchRoundedIcon />
              </InputAdornment>
            ),
          },
        }}
      />
      {patients.error && !patients.data ? (
        <ErrorState error={patients.error} onRetry={patients.reload} />
      ) : !patients.data ? (
        <LoadingList />
      ) : list.length === 0 ? (
        <EmptyState text={t(words.length ? "doctor.notFound" : "doctor.noPatients")} />
      ) : (
        <Stack spacing={1}>
          {list.map((patient) => (
            <Card key={patient.id}>
              <CardActionArea onClick={() => onOpenPatient(patient.id)} sx={{ p: 1.5 }}>
                <Stack direction="row" sx={{ alignItems: "center", gap: 1.5 }}>
                  <Avatar sx={{ bgcolor: "primary.light", color: "primary.main", fontWeight: 700, fontSize: 15 }}>
                    {patient.fio ? initials(patient.fio) : "#"}
                  </Avatar>
                  <Stack sx={{ minWidth: 0 }}>
                    <Typography noWrap sx={{ fontWeight: 650, fontSize: 15 }}>
                      {patient.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {t(patient.day >= today ? "doctor.nextVisit" : "doctor.lastVisit", {
                        date: formatDate(patient.day, i18n.language, false),
                      })}
                    </Typography>
                  </Stack>
                </Stack>
              </CardActionArea>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
