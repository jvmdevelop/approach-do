import type { Seeing } from "../../../shared/api/types";
import { parseProtocol, type ProtocolField } from "../../../shared/lib/protocol";

const ADVICE = /назнач|рекоменд|лечени|терапи(?!ев)|тағайында|ұсыныс|recommend|prescri|treatment|advice/iu;

export type Prescriptions = { seeing: Seeing; fields: ProtocolField[] };

function advice(seeing: Seeing): ProtocolField[] {
  return [...seeing.details]
    .sort((a, b) => a.group_num - b.group_num)
    .flatMap((detail) => {
      const fields = parseProtocol(detail.data) ?? [];
      return ADVICE.test(detail.group_name) ? fields : fields.filter((field) => ADVICE.test(field.label));
    })
    .filter((field) => field.value.trim());
}

export function latestPrescriptions(seeings: Seeing[]): Prescriptions | null {
  for (const seeing of [...seeings].sort((a, b) => b.create_date - a.create_date)) {
    const fields = advice(seeing);
    if (fields.length > 0) return { seeing, fields };
  }
  return null;
}
