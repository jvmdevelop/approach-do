import { FormControl, MenuItem, Select } from "@mui/material";
import { useTranslation } from "react-i18next";
import { getLanguagePreference, languageOptions, setLanguagePreference, type LanguagePreference } from "../i18n/config";

export function LanguageSelect() {
  const { t, i18n } = useTranslation();
  const preference = getLanguagePreference();
  return (
    <FormControl size="small" sx={{ minWidth: 118 }}>
      <Select
        aria-label={t("auth.language")}
        value={preference}
        onChange={(event) => setLanguagePreference(event.target.value as LanguagePreference)}
        renderValue={(value) =>
          value === "system"
            ? languageOptions.find((item) => item.code === i18n.language)?.label
            : languageOptions.find((item) => item.code === value)?.label
        }
      >
        <MenuItem value="system">{t("settings.systemLanguage")}</MenuItem>
        {languageOptions.map((item) => (
          <MenuItem value={item.code} key={item.code}>
            {item.label}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
