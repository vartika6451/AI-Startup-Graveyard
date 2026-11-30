/**
 * Minimal PDF 1.4 writer: text only, Helvetica and Helvetica-Bold, A4-ish Letter pages. No
 * external dependency, no fonts or images embedded, no links, no scripts and no form fields.
 * All text is escaped for PDF string syntax, restricted to Latin-1 (other characters become
 * "?"), stripped of control characters and wrapped. Page count and total size are capped.
 */
export interface PdfSection {
  heading: string;
  lines: string[];
}
export interface PdfDocument {
  title: string;
  sections: PdfSection[];
}

export const PDF_LIMITS = { maxPages: 40, maxLineChars: 90, maxLinesPerSection: 400, maxBytes: 1_000_000 } as const;

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;
const LEADING = 14;
const BODY_SIZE = 10;
const HEAD_SIZE = 13;
const LINES_PER_PAGE = Math.floor((PAGE_H - 2 * MARGIN) / LEADING);

/** Makes text safe for a PDF literal string: Latin-1 only, no controls, \ ( ) escaped. */
export function escapePdfText(s: string): string {
  let out = "";
  for (const ch of String(s)) {
    const c = ch.codePointAt(0) as number;
    if (c === 0x09) out += "    ";
    else if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) out += " ";
    else if (c > 0xff) out += "?";
    else if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else out += ch;
  }
  return out;
}

/** Wraps on spaces at a character budget (a conservative proxy for Helvetica width). */
export function wrapLine(text: string, max: number = PDF_LIMITS.maxLineChars): string[] {
  const words = String(text).replace(/[\r\n]+/g, " ").split(/ +/).filter((w) => w !== "");
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let cur = "";
  for (let w of words) {
    while (w.length > max) {
      if (cur) {
        lines.push(cur);
        cur = "";
      }
      lines.push(w.slice(0, max));
      w = w.slice(max);
    }
    if (cur === "") cur = w;
    else if (cur.length + 1 + w.length <= max) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

interface Row {
  text: string;
  bold: boolean;
}

export function buildPdf(doc: PdfDocument): Uint8Array {
  const rows: Row[] = [];
  const pushRows = (text: string, bold: boolean) => {
    for (const l of wrapLine(text, bold ? 70 : PDF_LIMITS.maxLineChars)) rows.push({ text: l, bold });
  };
  pushRows(doc.title, true);
  rows.push({ text: "", bold: false });
  for (const s of doc.sections) {
    pushRows(s.heading, true);
    let n = 0;
    for (const line of s.lines) {
      for (const l of wrapLine(line)) {
        if (n++ >= PDF_LIMITS.maxLinesPerSection) break;
        rows.push({ text: l, bold: false });
      }
      if (n > PDF_LIMITS.maxLinesPerSection) break;
    }
    if (n > PDF_LIMITS.maxLinesPerSection) rows.push({ text: "[section truncated]", bold: false });
    rows.push({ text: "", bold: false });
  }
  const pages: Row[][] = [];
  for (let i = 0; i < rows.length; i += LINES_PER_PAGE) pages.push(rows.slice(i, i + LINES_PER_PAGE));
  if (pages.length === 0) pages.push([]);
  let truncated = false;
  if (pages.length > PDF_LIMITS.maxPages) {
    pages.length = PDF_LIMITS.maxPages;
    truncated = true;
  }
  if (truncated) pages[pages.length - 1][pages[pages.length - 1].length - 1] = { text: "[report truncated at page limit]", bold: false };

  // Object numbering: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then page/content pairs.
  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 6 + i * 2);
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objs[5] = `<< /Title (${escapePdfText(doc.title.slice(0, 100))}) /Producer (AI Startup Graveyard risk report) >>`;
  pages.forEach((page, i) => {
    const pid = 6 + i * 2;
    const cid = pid + 1;
    let stream = `BT\n${LEADING} TL\n${MARGIN} ${PAGE_H - MARGIN - HEAD_SIZE} Td\n`;
    for (const r of page) {
      stream += r.bold ? `/F2 ${HEAD_SIZE} Tf\n` : `/F1 ${BODY_SIZE} Tf\n`;
      stream += `(${escapePdfText(r.text)}) Tj\nT*\n`;
    }
    stream += `ET\n/F1 8 Tf\nBT ${MARGIN} 30 Td (Page ${i + 1} of ${pages.length}. Heuristic risk index, not a prediction.) Tj ET\n`;
    objs[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`;
    objs[cid] = `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
  });

  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objs.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  if (out.length > PDF_LIMITS.maxBytes) throw new Error("pdf exceeds size cap");
  // Every character is <= 0xFF by construction, so one char is one byte.
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}
