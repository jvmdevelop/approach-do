import { useEffect, useState, type ReactNode } from "react";
import {
  AppBar,
  alpha,
  Avatar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  ButtonBase,
  Chip,
  Divider,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Paper,
  Toolbar,
  Typography,
} from "@mui/material";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { useTranslation } from "react-i18next";
import { BrandMark } from "../../shared/ui/brand/BrandLogo";
import { initials } from "../../shared/lib/format";
import { refreshAll } from "../../shared/lib/useResource";
import { isDemoMode } from "../../shared/api/transport";
import { useActiveSession } from "../../entities/session/model/session";
import { useBranches } from "../../entities/clinic/model/directory";
import { NotificationBell } from "../../features/notifications/ui/NotificationBell";
import { SettingsSheet } from "../../features/settings/ui/SettingsSheet";

export type Tab<K extends string> = { key: K; label: string; icon: ReactNode };

type AppShellProps<K extends string> = {
  tabs: Tab<K>[];
  active: K;
  onChange: (key: K) => void;
  children: ReactNode;
};

export function AppShell<K extends string>({ tabs, active, onChange, children }: AppShellProps<K>) {
  const { t } = useTranslation();
  const { session, signOut, setBranch } = useActiveSession();
  const branches = useBranches(session.clinic.id);
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const [branchAnchor, setBranchAnchor] = useState<HTMLElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [printRun, setPrintRun] = useState(0);

  function refresh() {
    setPrintRun((value) => value + 1);
    refreshAll();
  }
  const branchList = branches.data ?? [];
  const branch = branchList.find((item) => item.id === session.branchId);

  useEffect(() => {
    if (branchList.length > 0 && !branch) setBranch(branchList[0].id);
  }, [branchList, branch, setBranch]);

  return (
    <Box sx={{ minHeight: "100dvh", bgcolor: "background.default", display: "flex", flexDirection: "column" }}>
      <AppBar
        position="sticky"
        elevation={0}
        color="inherit"
        sx={{
          bgcolor: (theme) => alpha(theme.palette.background.paper, 0.88),
          backdropFilter: "saturate(180%) blur(14px)",
          color: "text.primary",
          borderBottom: 1,
          borderColor: "divider",
          pt: "env(safe-area-inset-top)",
        }}
      >
        <Toolbar sx={{ gap: 1.25, minHeight: { xs: 60 }, maxWidth: 640, width: "100%", mx: "auto", px: { xs: 2 } }}>
          <ButtonBase
            onClick={refresh}
            aria-label={t("common.refresh")}
            title={t("common.refresh")}
            sx={{ borderRadius: 2, p: 0.25, m: -0.25, flex: "none" }}
          >
            <BrandMark key={printRun} size={34} animation="print" title="" />
          </ButtonBase>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography noWrap sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>
              {session.clinic.name}
            </Typography>
            {branch && (
              <Chip
                size="small"
                icon={<PlaceOutlinedIcon />}
                label={branch.short_name || branch.name}
                onClick={branchList.length > 1 ? (event) => setBranchAnchor(event.currentTarget) : undefined}
                sx={{
                  mt: 0.25,
                  height: 22,
                  maxWidth: "100%",
                  bgcolor: "transparent",
                  px: 0,
                  "& .MuiChip-label": { px: 0.5, fontSize: 12, color: "text.secondary" },
                  "& .MuiChip-icon": { ml: 0, fontSize: 14 },
                }}
              />
            )}
          </Box>
          {isDemoMode() && (
            <Chip
              size="small"
              color="warning"
              label={t("common.demoBadge")}
              sx={{
                height: 22,
                fontSize: 11.5,
                bgcolor: (theme) => alpha(theme.palette.warning.main, 0.14),
                color: "warning.main",
              }}
            />
          )}
          <NotificationBell />
          <IconButton
            onClick={(event) => setProfileAnchor(event.currentTarget)}
            aria-label={session.name}
            sx={{ p: 0.25 }}
          >
            <Avatar sx={{ width: 34, height: 34, fontSize: 14, fontWeight: 700, bgcolor: "primary.main" }}>
              {initials(session.name)}
            </Avatar>
          </IconButton>
        </Toolbar>
      </AppBar>

      <Menu anchorEl={branchAnchor} open={Boolean(branchAnchor)} onClose={() => setBranchAnchor(null)}>
        {branchList.map((item) => (
          <MenuItem
            key={item.id}
            selected={item.id === branch?.id}
            onClick={() => {
              setBranch(item.id);
              setBranchAnchor(null);
            }}
          >
            <ListItemIcon>{item.id === branch?.id && <CheckRoundedIcon fontSize="small" />}</ListItemIcon>
            {item.name}
          </MenuItem>
        ))}
      </Menu>

      <Menu
        anchorEl={profileAnchor}
        open={Boolean(profileAnchor)}
        onClose={() => setProfileAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: 240 } } }}
      >
        <Box sx={{ px: 2, py: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>{session.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t(session.role === "patient" ? "common.patient" : "common.doctor")} · {session.clinic.name}
          </Typography>
        </Box>
        <Divider />
        <MenuItem
          onClick={() => {
            setProfileAnchor(null);
            setSettingsOpen(true);
          }}
        >
          <ListItemIcon>
            <SettingsOutlinedIcon fontSize="small" />
          </ListItemIcon>
          {t("settings.open")}
        </MenuItem>
        <MenuItem onClick={signOut}>
          <ListItemIcon>
            <LogoutRoundedIcon fontSize="small" />
          </ListItemIcon>
          {t("common.signOut")}
        </MenuItem>
      </Menu>

      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <Box
        component="main"
        sx={{
          flex: 1,
          width: "100%",
          maxWidth: 640,
          mx: "auto",
          px: 2,
          pt: 2,
          pb: "calc(88px + env(safe-area-inset-bottom))",
        }}
      >
        {children}
      </Box>

      {tabs.length > 1 && (
        <Paper
          elevation={0}
          square
          sx={{
            position: "fixed",
            left: 0,
            right: 0,
            bottom: 0,
            borderTop: 1,
            borderColor: "divider",
            bgcolor: (theme) => alpha(theme.palette.background.paper, 0.92),
            backdropFilter: "saturate(180%) blur(14px)",
            pb: "env(safe-area-inset-bottom)",
            zIndex: 10,
          }}
        >
          <BottomNavigation
            showLabels
            value={active}
            onChange={(_, value: K) => onChange(value)}
            sx={{
              maxWidth: 640,
              mx: "auto",
              height: 64,
              "& .MuiBottomNavigationAction-label": { fontSize: 12, fontWeight: 600, mt: 0.25 },
            }}
          >
            {tabs.map((tab) => (
              <BottomNavigationAction key={tab.key} value={tab.key} label={tab.label} icon={tab.icon} />
            ))}
          </BottomNavigation>
        </Paper>
      )}
    </Box>
  );
}
