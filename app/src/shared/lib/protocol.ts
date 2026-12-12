export type ProtocolField = { label: string; value: string };

const FOLLOW_UP =
  /(?:повторн\S*\s+(?:при[её]м|явка|осмотр)|қайта қабылдау|follow-up visit)\D{0,40}?(\d{2})\.(\d{2})\.(\d{4})/iu;

export function followUpDate(details: { group_name: string; data: string }[]) {
  for (const detail of details) {
    const match = `${detail.group_name}: ${detail.data}`.match(FOLLOW_UP);
    if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return null;
}

const HTML = /<\/?[a-z][^>]*>|&(?:[a-z]+|#\d+);/i;

function unserialize(source: string): unknown {
  const bytes = new TextEncoder().encode(source);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let pos = 0;

  function expect(text: string) {
    for (const char of text) if (bytes[pos++] !== char.charCodeAt(0)) throw new Error("unexpected token");
  }

  function until(char: string) {
    const end = bytes.indexOf(char.charCodeAt(0), pos);
    if (end < 0) throw new Error("unexpected end");
    const text = decoder.decode(bytes.subarray(pos, end));
    pos = end + 1;
    return text;
  }

  function size() {
    const text = until(":");
    if (!/^\d+$/.test(text)) throw new Error("invalid length");
    return Number(text);
  }

  function read(): unknown {
    const type = String.fromCharCode(bytes[pos++]);
    if (type === "N") {
      expect(";");
      return null;
    }
    expect(":");
    if (type === "i" || type === "d") return Number(until(";"));
    if (type === "b") return until(";") === "1";
    if (type === "s") {
      const length = size();
      expect('"');
      if (pos + length > bytes.length) throw new Error("unexpected end");
      const text = decoder.decode(bytes.subarray(pos, pos + length));
      pos += length;
      expect('";');
      return text;
    }
    if (type === "a") {
      const count = size();
      expect("{");
      const items: unknown[] = [];
      for (let i = 0; i < count; i++) {
        read();
        items.push(read());
      }
      expect("}");
      return items;
    }
    throw new Error("unsupported type");
  }

  const result = read();
  if (pos !== bytes.length) throw new Error("trailing data");
  return result;
}

export function plainText(value: string) {
  if (!HTML.test(value)) return value.trim();
  const marked = value
    .replace(/\s+/g, " ")
    .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<li[^>]*>/gi, "- ");
  const text = new DOMParser().parseFromString(marked, "text/html").body.textContent ?? "";
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && line !== "-")
    .join("\n");
}

function fieldValue(type: string, options: string, value: string) {
  const parts = () =>
    value
      .split("|")
      .map((part) => plainText(part))
      .filter(Boolean);
  if (type === "select2" || type === "checkbox") return parts().join(", ");
  if (type === "mkb") return [...new Set(parts().filter((part) => !/^\d+$/.test(part)))].join(", ");
  const text = plainText(value);
  return type === "numbers" && text ? `${text} ${options.trim()}`.trim() : text;
}

export function parseProtocol(data: string): ProtocolField[] | null {
  if (!/^a:\d+:\{/.test(data)) {
    const value = plainText(data);
    return value ? [{ label: "", value }] : [];
  }
  try {
    const rows = unserialize(data);
    if (!Array.isArray(rows)) return null;
    return rows
      .filter(Array.isArray)
      .map((row: unknown[]) => {
        const [label, type, options, , , value] = row.map((cell) =>
          cell === null || cell === undefined ? "" : String(cell),
        );
        return {
          label: plainText(label ?? "").replace(/[\s:=]+$/, ""),
          value: fieldValue(type ?? "", options ?? "", value ?? ""),
        };
      })
      .filter((field) => field.value);
  } catch {
    return null;
  }
}
