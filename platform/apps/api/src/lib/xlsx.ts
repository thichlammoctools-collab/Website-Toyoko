/** Tạo file .xlsx tối giản: nhiều trang tính, cột chữ, số và ngày. Ô chữ luôn ghi dạng chữ nên không bao giờ thành công thức. */
export type CellKind = 'text' | 'num' | 'date';
export type CellValue = string | number | null;
export interface Column { label: string; kind: CellKind; /** Cộng cột này ở dòng cuối bảng. */ sum?: boolean; width?: number }
export interface Table { title?: string; cols: Column[]; rows: CellValue[][] }
export interface Sheet { name: string; tables: Table[] }

const VN_OFFSET = 7 * 3600_000;
/** Bỏ ký tự điều khiển vì XML không cho phép, Excel sẽ báo file hỏng. */
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** Số ngày kiểu Excel của ngày theo giờ Việt Nam. */
export const excelDay = (ms: number) => Math.floor((ms + VN_OFFSET) / 86_400_000) + 25569;

export const sumOf = (t: Table, i: number) => t.rows.reduce((s, r) => s + Number(r[i] ?? 0), 0);
export const hasTotal = (t: Table) => t.rows.length > 0 && t.cols.some((c) => c.sum);

// Thứ tự kiểu ô trong STYLES (cellXfs)
const S = { text: 0, num: 1, date: 2, title: 3, muted: 4, head: 5, headNum: 6, total: 7, totalNum: 8, h2: 9 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="16"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FF566276"/><name val="Arial"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9EDF3"/></patternFill></fill></fills>
<borders count="2"><border/><border><left/><right/><top style="thin"><color rgb="FF566276"/></top><bottom/></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="10"><xf/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf><xf fontId="2" applyFont="1"/><xf fontId="3" applyFont="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf><xf fontId="1" borderId="1" applyFont="1" applyBorder="1"/><xf numFmtId="3" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const text = (ref: string, s: string, style: number) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(s)}</t></is></c>`;

function sheetXml(sheet: Sheet, intro: string[]): string {
  const rows: string[] = [];
  let n = 0;
  const push = (cells: (ref: (i: number) => string) => string) => { n++; rows.push(`<row r="${n}">${cells((i) => colName(i) + n)}</row>`); };
  intro.forEach((s, k) => push((ref) => text(ref(0), s, k ? S.muted : S.title)));
  let filter = ''; let headRow = 0;
  for (const t of sheet.tables) {
    n++;
    if (t.title) push((ref) => text(ref(0), t.title!, S.h2));
    push((ref) => t.cols.map((c, i) => text(ref(i), c.label, c.kind === 'num' ? S.headNum : S.head)).join(''));
    const head = n;
    for (const r of t.rows) push((ref) => t.cols.map((c, i) => {
      const v = r[i];
      if (v == null || v === '') return '';
      if (typeof v === 'string' || c.kind === 'text') return text(ref(i), String(v), S.text);
      return c.kind === 'date' ? `<c r="${ref(i)}" s="${S.date}"><v>${excelDay(v)}</v></c>` : `<c r="${ref(i)}" s="${S.num}"><v>${v}</v></c>`;
    }).join(''));
    if (sheet.tables.length === 1) { headRow = head; if (t.rows.length) filter = `<autoFilter ref="A${head}:${colName(t.cols.length - 1)}${n}"/>`; }
    if (hasTotal(t)) {
      const last = n;
      push((ref) => t.cols.map((c, i) => (c.sum ? `<c r="${ref(i)}" s="${S.totalNum}"><f>SUM(${colName(i)}${head + 1}:${colName(i)}${last})</f><v>${sumOf(t, i)}</v></c>` : i === 0 ? text(ref(0), 'Cộng', S.total) : `<c r="${ref(i)}" s="${S.total}"/>`)).join(''));
    }
  }
  const width = (i: number) => Math.max(...sheet.tables.map((t) => { const c = t.cols[i]; return c ? c.width ?? (c.kind === 'num' ? 16 : c.kind === 'date' ? 13 : 20) : 0; }));
  const count = Math.max(...sheet.tables.map((t) => t.cols.length));
  const cols = Array.from({ length: count }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(i)}" customWidth="1"/>`).join('');
  const pane = headRow ? `<pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData>${filter}<pageSetup paperSize="9" orientation="${count > 6 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const deflate = async (b: Uint8Array) => new Uint8Array(await new Response(new Response(b).body!.pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

async function zip(files: [string, string][]): Promise<Uint8Array> {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let at = 0;
  for (const [name, body] of files) {
    const raw = enc.encode(body); const data = await deflate(raw); const nm = enc.encode(name);
    // Các trường chung của hai loại đầu mục: phiên bản, cờ, cách nén, ngày giờ (01/01/1980), CRC, cỡ nén, cỡ gốc, độ dài tên.
    const common = (v: DataView, o: number) => { v.setUint16(o, 20, true); v.setUint16(o + 4, 8, true); v.setUint16(o + 8, 33, true); v.setUint32(o + 10, crc32(raw), true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, raw.length, true); v.setUint16(o + 22, nm.length, true); };
    const local = new Uint8Array(30 + nm.length); const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); common(lv, 4); local.set(nm, 30);
    const cen = new Uint8Array(46 + nm.length); const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(cv, 6); cv.setUint32(42, at, true); cen.set(nm, 46);
    parts.push(local, data); central.push(cen); at += local.length + data.length;
  }
  const end = new Uint8Array(22); const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, central.reduce((s, c) => s + c.length, 0), true); ev.setUint32(16, at, true);
  const all = [...parts, ...central, end]; const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/** `intro`: các dòng đầu mỗi trang tính, dòng thứ nhất là tiêu đề. */
export function buildXlsx(sheets: Sheet[], intro: string[]): Promise<Uint8Array> {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'; const P = 'http://schemas.openxmlformats.org/package/2006';
  const M = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${M}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s, intro)]),
  ]);
}
