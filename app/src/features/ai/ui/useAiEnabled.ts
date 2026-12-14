import { api } from "../../../shared/api/gateway";
import { useResource } from "../../../shared/lib/useResource";
import { useActiveSession } from "../../../entities/session/model/session";

export function useAiEnabled() {
  const { session } = useActiveSession();
  const status = useResource(`${session.clinic.id}:ai-status`, api.aiStatus);
  return status.data?.enabled === true;
}
