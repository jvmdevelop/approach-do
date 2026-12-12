import { Chip, Stack } from "@mui/material";
import { useTranslation } from "react-i18next";
import { useActiveSession } from "../../../entities/session/model/session";
import { useBranches } from "../../../entities/clinic/model/directory";

type Props = { value: number | undefined; onChange: (branchId: number | undefined) => void };

export function BranchFilter({ value, onChange }: Props) {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const branches = useBranches(session.clinic.id).data ?? [];
  if (branches.length < 2) return null;
  const options = [
    { id: undefined, name: t("manager.allBranches") },
    ...branches.map((b, _, all) => ({
      id: b.id,
      name: b.short_name && all.filter((o) => o.short_name === b.short_name).length === 1 ? b.short_name : b.name,
    })),
  ];
  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{ mt: 2, overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}
    >
      {options.map((option) => (
        <Chip
          key={option.id ?? "all"}
          label={option.name}
          clickable
          color={option.id === value ? "primary" : "default"}
          variant={option.id === value ? "filled" : "outlined"}
          onClick={() => onChange(option.id)}
          sx={{ flex: "none", fontWeight: 600 }}
        />
      ))}
    </Stack>
  );
}
