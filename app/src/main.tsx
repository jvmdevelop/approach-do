import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppTheme } from "./app/providers/AppTheme";
import { AppSplash } from "./app/providers/AppSplash";
import { SessionProvider } from "./entities/session/model/session";
import "./shared/i18n/config";
import "./app/styles/global.css";
import { initTransport } from "./shared/api/transport";

void initTransport().then(() =>
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <AppTheme>
        <AppSplash>
          <SessionProvider>
            <App />
          </SessionProvider>
        </AppSplash>
      </AppTheme>
    </React.StrictMode>,
  ),
);
