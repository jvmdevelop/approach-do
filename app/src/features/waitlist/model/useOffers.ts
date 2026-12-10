import { useEffect } from "react";
import { api } from "../../../shared/api/gateway";
import type { Offer } from "../../../shared/api/types";
import { useResource } from "../../../shared/lib/useResource";

const POLL_MS = 8000;

export function useOffers(key: string, enabled: boolean): { offers: Offer[]; reload: () => void } {
  const { data, reload } = useResource(enabled ? key : null, api.offers);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, reload]);

  return { offers: enabled ? (data ?? []) : [], reload };
}
