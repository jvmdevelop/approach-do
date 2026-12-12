import type { Seeing } from "../../../shared/api/types";
import { formatFullDate } from "../../../shared/lib/format";
import { parseProtocol } from "../../../shared/lib/protocol";

type DocumentInput = {
  seeing: Seeing;
  language: string;
  clinic: string;
  branch?: string;
  patient: string;
  doctor?: string;
  labels: { title: string; patient: string; doctor: string; date: string; note: string };
};

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`).replace(/\n/g, "<br>");

export function seeingDocument({ seeing, language, clinic, branch, patient, doctor, labels }: DocumentInput) {
  const when = formatFullDate(seeing.create_date, language);
  const groups = [...seeing.details]
    .sort((a, b) => a.group_num - b.group_num)
    .map((detail) => {
      const fields = parseProtocol(detail.data) ?? [];
      const rows = fields
        .map((field) =>
          field.label
            ? `<p><span class="label">${escape(field.label)}:</span> ${escape(field.value)}</p>`
            : `<p>${escape(field.value)}</p>`,
        )
        .join("");
      return `<section><h2>${escape(detail.group_name)}</h2>${rows}</section>`;
    })
    .join("");
  const meta = [
    [labels.patient, patient],
    [labels.doctor, doctor ?? ""],
    [labels.date, when],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `<tr><td>${escape(label)}</td><td>${escape(value)}</td></tr>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="${escape(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(labels.title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #101828; font-size: 12.5pt; line-height: 1.45; margin: 0; }
  header { border-bottom: 2px solid #0b72d9; padding-bottom: 10px; margin-bottom: 16px; }
  .clinic { font-size: 15pt; font-weight: 700; }
  .branch { color: #667085; }
  h1 { font-size: 18pt; margin: 18px 0 8px; }
  table { border-collapse: collapse; margin-bottom: 12px; }
  td { padding: 2px 12px 2px 0; vertical-align: top; }
  td:first-child { color: #667085; }
  h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: .05em; color: #0757ae; margin: 18px 0 6px; }
  p { margin: 0 0 6px; white-space: normal; }
  .label { color: #667085; }
  footer { margin-top: 28px; padding-top: 10px; border-top: 1px solid #e4e9f0; color: #667085; font-size: 10pt; }
</style>
</head>
<body>
<header><div class="clinic">${escape(clinic)}</div>${branch ? `<div class="branch">${escape(branch)}</div>` : ""}</header>
<h1>${escape(labels.title)}</h1>
<table>${meta}</table>
${groups}
<footer>${escape(labels.note)}</footer>
</body>
</html>`;
}
