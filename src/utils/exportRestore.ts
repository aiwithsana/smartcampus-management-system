import type { AcademyDB, Admission, Exam, FeePayment, ResultRecord, Student } from '../types/academy.ts';
import { formatMoney, gradeFromPct } from './academyLogic.ts';
import { decryptFromVault } from './crypto.ts';
import {
  decryptXlsxWithDirectorCredentials,
  EncryptedWorkbookError,
  isCfbfContainer,
  type OfflineVaultWorkbookModel,
} from './xlsxOffcrypto.ts';

/* ===== Safe XLSX / ZIP Engine ===== */
const CRC_TABLE = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(u8: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < u8.length; i++) {
    c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
  }
  return (~c) >>> 0;
}

export function zipStoreBytes(files: { name: string; text: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const d = new Date();
  const dt = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dd = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

  for (const f of files) {
    const nm = enc.encode(f.name);
    const data = enc.encode(f.text);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(10, dt, true);
    local.setUint16(12, dd, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(local.buffer), nm, data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(12, dt, true);
    cen.setUint16(14, dd, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nm.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nm);

    offset += 30 + nm.length + data.length;
  }

  const csz = central.reduce((n, b) => n + b.byteLength, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, files.length, true);
  eocd.setUint16(10, files.length, true);
  eocd.setUint32(12, csz, true);
  eocd.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(eocd.buffer)];
  const total = all.reduce((n, b) => n + b.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of all) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

export function zipStore(files: { name: string; text: string }[]): Blob {
  const bytes = zipStoreBytes(files);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return btoa(parts.join(''));
}

function xmlEsc(v: unknown): string {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function colLetter(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  }
  return s;
}

function sheetXml(rows: unknown[][], sheetProtectionAttr?: string): string {
  const nc = Math.max(1, ...rows.map((r) => r.length));
  const widths = Array.from({ length: nc }, (_, c) =>
    Math.min(50, Math.max(10, ...rows.slice(0, 200).map((r) => String(r[c] ?? '').length + 2)))
  );
  const data = rows
    .map(
      (r, i) =>
        `<row r="${i + 1}">` +
        r
          .map((v, c) => {
            if (v === null || v === undefined || v === '') return '';
            const ref = colLetter(c) + (i + 1);
            const s = i ? '' : ' s="1"';
            return typeof v === 'number' && Number.isFinite(v)
              ? `<c r="${ref}"${s}><v>${v}</v></c>`
              : `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
          })
          .join('') +
        '</row>'
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths
    .map((x, i) => `<col min="${i + 1}" max="${i + 1}" width="${x}" customWidth="1"/>`)
    .join('')}</cols><sheetData>${data}</sheetData>${
    sheetProtectionAttr ? `<sheetProtection ${sheetProtectionAttr}/>` : ''
  }${rows.length > 1 ? `<autoFilter ref="A1:${colLetter(nc - 1)}${rows.length}"/>` : ''}</worksheet>`;
}

const SHEET_LABELS: Record<string, string> = {
  students: 'Students',
  admissions: 'Admissions',
  attendance: 'Attendance',
  exams: 'Exams',
  results: 'Results',
  fees: 'Payments',
  expenses: 'Expenses',
  guardians: 'Guardians',
  subjects: 'Subjects',
  staff: 'Staff',
  staffAttendance: 'Staff Attendance',
  timetable: 'Timetable',
  notices: 'Notices',
  staffTasks: 'Staff Tasks',
  gateLogs: 'Gate Logs',
  classes: 'Classes',
  feeStructureColumns: 'Fee Columns',
  feeStructures: 'Fee Structure',
  feeTypes: 'Fee Types',
  salaryRecords: 'Salary Increments',
  biometricProfiles: 'Biometric Profiles',
  biometricLogs: 'Biometric Logs',
};

const TABLE_NAME_MAP: Record<string, keyof AcademyDB> = {
  Students: 'students',
  Admissions: 'admissions',
  Attendance: 'attendance',
  Exams: 'exams',
  Results: 'results',
  Payments: 'fees',
  Fees: 'fees',
  Expenses: 'expenses',
  Guardians: 'guardians',
  Subjects: 'subjects',
  Staff: 'staff',
  'Staff Attendance': 'staffAttendance',
  Timetable: 'timetable',
  Notices: 'notices',
  'Staff Tasks': 'staffTasks',
  'Gate Logs': 'gateLogs',
  Classes: 'classes',
  'Fee Columns': 'feeStructureColumns',
  'Fee Structure': 'feeStructures',
  'Fee Types': 'feeTypes',
  'Salary Increments': 'salaryRecords',
  'Biometric Profiles': 'biometricProfiles',
  'Biometric Logs': 'biometricLogs',
};

export const EXPORTABLE_ARRAY_KEYS: (keyof AcademyDB)[] = [
  'students',
  'admissions',
  'attendance',
  'exams',
  'results',
  'fees',
  'expenses',
  'guardians',
  'subjects',
  'staff',
  'staffAttendance',
  'timetable',
  'notices',
  'staffTasks',
  'gateLogs',
  'classes',
  'feeStructureColumns',
  'feeStructures',
  'feeTypes',
  'salaryRecords',
  'biometricProfiles',
  'biometricLogs',
];

function getTableRows(db: AcademyDB, key: keyof AcademyDB): unknown[][] {
  const arr = (db[key] || []) as unknown[];
  if (!arr.length) {
    return [[key === 'classes' || key === 'feeTypes' ? 'name' : 'id']];
  }
  if (typeof arr[0] === 'string') {
    return [['name'], ...arr.map((x) => [x])];
  }
  const recs = arr as Record<string, unknown>[];
  const keys = Array.from(new Set(recs.flatMap((r) => Object.keys(r || {}))))
    .filter((k) => k !== 'photo' && k !== 'rollCls' && k !== 'customFields')
    .sort((x, y) => (x === 'id' ? -1 : y === 'id' ? 1 : 0));

  const schemaFields = (db.customFieldSchemas as Record<string, { key: string; label: string }[]> | undefined)?.[
    String(key)
  ] || [];
  const customKeys = Array.from(
    new Set([
      ...schemaFields.map((f) => f.key),
      ...recs.flatMap((r) =>
        r?.customFields && typeof r.customFields === 'object'
          ? Object.keys(r.customFields as Record<string, unknown>)
          : []
      ),
    ])
  );
  const customHeaderMap = new Map(schemaFields.map((f) => [f.key, f.label]));

  const hasStudentId = keys.includes('studentId');
  const studentById = new Map(db.students.map((s) => [s.id, s]));

  return [
    [
      ...keys,
      ...customKeys.map((ck) => customHeaderMap.get(ck) || ck),
      ...(hasStudentId ? ['Student Name (info)', 'Class (info)'] : []),
    ],
    ...recs.map((r) => {
      const stu = hasStudentId ? studentById.get(String(r.studentId || '')) : undefined;
      const cf = (r.customFields && typeof r.customFields === 'object'
        ? r.customFields
        : {}) as Record<string, unknown>;
      return [
        ...keys.map((c) => {
          const v = r[c];
          return v && typeof v === 'object' ? JSON.stringify(v) : v;
        }),
        ...customKeys.map((ck) => {
          const cv = cf[ck];
          if (cv === undefined || cv === null) return '';
          if (typeof cv === 'boolean') return cv ? 'Yes' : 'No';
          return cv;
        }),
        ...(hasStudentId ? [stu?.name || 'Unknown', stu?.className || ''] : []),
      ];
    }),
  ];
}

export interface DirectorXlsxBuildOptions {
  directorVaultKey?: string | null;
  includeSecuritySheets?: boolean;
  sheetProtectionAttr?: string;
  workbookProtectionAttr?: string;
}

export function buildDirectorSheetCollection(
  db: AcademyDB,
  includeFullJsonSheet = false,
  opts?: DirectorXlsxBuildOptions
): { name: string; rows: unknown[][] }[] {
  const used = new Set<string>();
  const sheets: { name: string; rows: unknown[][] }[] = [];
  const addSheet = (rawName: string, rows: unknown[][]) => {
    let s = String(rawName).replace(/[[\]*?:/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
    const base = s;
    let i = 2;
    while (used.has(s.toLowerCase())) {
      s = `${base.slice(0, 28)} ${i++}`;
    }
    used.add(s.toLowerCase());
    sheets.push({ name: s, rows });
  };

  // Sheet 1 = Students, Sheet 2 = Admissions, Sheet 3 = Attendance, ... then Security/Passwords (when authorized) & Summary
  for (const k of EXPORTABLE_ARRAY_KEYS) {
    addSheet(SHEET_LABELS[String(k)] || String(k), getTableRows(db, k));
  }

  if (opts?.includeSecuritySheets) {
    const vk = opts.directorVaultKey || null;
    addSheet('Staff & User Passwords', [
      [
        'User ID',
        'Name',
        'Username',
        'Role',
        'Phone',
        'Password (Director Vault)',
        'Active',
        'Designation',
        'Shift',
        'Classes',
        'Student ID',
        'Password Updated',
        'Created At',
      ],
      ...(db.users || []).map((u) => {
        const plainPw = u.vaultCipher ? decryptFromVault(u.vaultCipher, vk) : null;
        return [
          u.id,
          u.name,
          u.username,
          u.role,
          u.phone || '',
          plainPw || (u.passwordHash ? '[Salted Hash Only — Reset Password to Store in Vault]' : ''),
          u.active ? 'Active' : 'Disabled',
          u.designation || '',
          u.shift || '',
          Array.isArray(u.classes) ? u.classes.join(', ') : '',
          u.studentId || '',
          u.passwordUpdatedAt || '',
          u.createdAt || '',
        ];
      }),
    ]);

    const roleMap = db.securityConfig?.roleConnectionPasswords || {};
    addSheet('Role Connection Passwords', [
      ['Role', 'Portal Connection Password (Director Vault)', 'Updated At'],
      ...Object.entries(roleMap).map(([roleKey, cred]) => {
        const plainConn = cred?.vaultCipher ? decryptFromVault(cred.vaultCipher, vk) : null;
        return [
          roleKey,
          plainConn || '[Salted Hash Only]',
          cred?.updatedAt || '',
        ];
      }),
    ]);

    addSheet('Security & Audit Logs', [
      ['Event ID', 'Timestamp', 'Actor', 'Role', 'Action', 'Target', 'Status'],
      ...(db.securityLogs || []).map((ev) => [
        ev.id,
        ev.timestamp,
        ev.actor,
        ev.role,
        ev.action,
        ev.target || '',
        ev.status,
      ]),
    ]);

    addSheet('App Configuration', [
      ['Setting Key', 'Value'],
      ['Academy Name', db.securityConfig?.academyName || 'SmartCampus'],
      ['Institution Level', db.securityConfig?.institutionLevel || 'all'],
      ['Auto Lock (Minutes)', db.securityConfig?.autoLockMinutes ?? 15],
      ['Max Failed Login Attempts', db.securityConfig?.maxFailedAttempts ?? 5],
      ['Director Phone (Masked)', db.securityConfig?.otpMeta?.maskedPhone || 'Not Set'],
      ['OTP Notifications (ntfy / Telegram / Authenticator)', `${Boolean(db.securityConfig?.otpMeta?.ntfyEnabled)} / ${Boolean(db.securityConfig?.otpMeta?.telegramEnabled)} / ${Boolean(db.securityConfig?.otpMeta?.totpEnabled)}`],
      ['Encrypted Vault Folder', db.securityConfig?.directorVaultMeta?.serverFolderPath || db.securityConfig?.directorVaultMeta?.folderLabel || 'Not Configured'],
      ['Last Vault Sync', db.securityConfig?.directorVaultMeta?.lastVaultSyncAt || 'Pending'],
      ['WhatsApp Country Code', db.autoSettings?.cc || '92'],
      ['Default Language', db.autoSettings?.lang || 'rur'],
    ]);
  }

  const now = new Date().toLocaleString();
  addSheet('Summary', [
    ['Sheet No', 'Table', 'Records', 'Last Updated'],
    ...EXPORTABLE_ARRAY_KEYS.map((k, idx) => [
      idx + 1,
      SHEET_LABELS[String(k)] || String(k),
      Array.isArray(db[k]) ? (db[k] as unknown[]).length : 0,
      now,
    ]),
  ]);

  if (includeFullJsonSheet) {
    const raw = JSON.stringify({ ...db, restorePoints: [] });
    const chunks: unknown[][] = [['chunk', 'json']];
    for (let i = 0; i < raw.length; i += 24000) {
      chunks.push([Math.floor(i / 24000), raw.slice(i, i + 24000)]);
    }
    addSheet('Full Backup JSON', chunks);
  }

  return sheets;
}

export function buildOfflineVaultModel(
  db: AcademyDB,
  directorVaultKey?: string | null
): OfflineVaultWorkbookModel {
  const sheets = buildDirectorSheetCollection(db, false, {
    directorVaultKey,
    includeSecuritySheets: true,
  });
  return {
    academyName: db.securityConfig?.academyName || 'SmartCampus',
    generatedAt: new Date().toLocaleString(),
    sheetCount: sheets.length,
    sheets: sheets.map((s) => ({
      name: s.name,
      rows: s.rows.map((r) =>
        r.map((cell) => (typeof cell === 'number' || typeof cell === 'boolean' ? cell : String(cell ?? '')))
      ),
    })),
  };
}

export function buildXlsxFiles(
  db: AcademyDB,
  includeFullJsonSheet = false,
  opts?: DirectorXlsxBuildOptions
): { name: string; text: string }[] {
  const sheets = buildDirectorSheetCollection(db, includeFullJsonSheet, opts);

  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

  const files: { name: string; text: string }[] = [
    {
      name: '[Content_Types].xml',
      text:
        H +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
          )
          .join('')}</Types>`,
    },
    {
      name: '_rels/.rels',
      text:
        H +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      text:
        H +
        `<workbook xmlns="${M}" xmlns:r="${R}">${
          opts?.workbookProtectionAttr ? `<workbookProtection ${opts.workbookProtectionAttr}/>` : ''
        }<sheets>${sheets
          .map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      text:
        H +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: 'xl/styles.xml',
      text:
        H +
        `<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      text: sheetXml(s.rows, opts?.sheetProtectionAttr),
    })),
  ];

  return files;
}

export function buildXlsxUint8Array(
  db: AcademyDB,
  includeFullJsonSheet = false,
  opts?: DirectorXlsxBuildOptions
): Uint8Array {
  return zipStoreBytes(buildXlsxFiles(db, includeFullJsonSheet, opts));
}

export function buildXlsxBlob(
  db: AcademyDB,
  includeFullJsonSheet = false,
  opts?: DirectorXlsxBuildOptions
): Blob {
  const bytes = buildXlsxUint8Array(db, includeFullJsonSheet, opts);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function buildExcelXmlBlob(db: AcademyDB): Blob {
  const sheets = EXPORTABLE_ARRAY_KEYS.map((k) => ({
    name: SHEET_LABELS[String(k)] || String(k),
    rows: getTableRows(db, k),
  }));

  const worksheetsXml = sheets
    .map(
      (s) =>
        `<Worksheet ss:Name="${xmlEsc(s.name.slice(0, 31))}"><Table>${s.rows
          .map(
            (r) =>
              `<Row>${r
                .map((cell) => {
                  const isNum = typeof cell === 'number' && Number.isFinite(cell);
                  return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${xmlEsc(cell)}</Data></Cell>`;
                })
                .join('')}</Row>`
          )
          .join('')}</Table></Worksheet>`
    )
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${worksheetsXml}</Workbook>`;
  return new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
}

/* ===== Universal Restore Engine (JSON / XLSX / SpreadsheetML XLS / HTML Table / CSV) ===== */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const NUMERIC_KEY_RE = /(amount|marks|fee|total|salary|period)$/i;

function rowsToRecords(rows: unknown[][]): Record<string, unknown>[] {
  if (!rows || rows.length < 2) return [];
  const headers = rows[0].map((x) => String(x ?? '').trim());
  return rows
    .slice(1)
    .filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
    .map((r) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((k, i) => {
        if (!k || /\(info\)$/i.test(k)) return;
        let v: unknown = r[i] ?? '';
        if (typeof v === 'string') {
          const trimmed = v.trim();
          if (/^[[{]/.test(trimmed)) {
            try {
              v = JSON.parse(trimmed);
            } catch {
              v = trimmed;
            }
          } else if (trimmed !== '' && NUMERIC_KEY_RE.test(k) && Number.isFinite(Number(trimmed))) {
            v = Number(trimmed);
          } else {
            v = trimmed;
          }
        }
        obj[k] = v;
      });
      return obj;
    });
}

function guessTableKey(headers: unknown[]): keyof AcademyDB | null {
  const s = new Set(headers.map((x) => String(x || '').trim().toLowerCase()));
  const has = (k: string) => s.has(k.toLowerCase());
  if (has('amount') && has('type')) return 'fees';
  if (has('studentid') && (has('marks') || has('examid'))) return 'results';
  if (has('tuitionfee') || has('examfee')) return 'feeStructures';
  if (has('guardian')) return 'students';
  if (has('studentid') && has('classname') && has('year')) return 'admissions';
  if (has('studentid') && has('status')) return 'attendance';
  if (has('staffid') && has('status')) return 'staffAttendance';
  if (has('day') && has('period') && has('classname')) return 'timetable';
  if (has('cnic') && has('shift')) return 'staff';
  if ((has('subject') || has('subjects') || has('totalmarks')) && !has('studentid')) return 'exams';
  return null;
}

function sheetsToObject(sheets: Record<string, unknown[][]>): Record<string, unknown> {
  const fullSheet = Object.keys(sheets).find((n) => /full backup json/i.test(n));
  if (fullSheet) {
    const raw = sheets[fullSheet]
      .slice(1)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map((r) => String(r[1] ?? ''))
      .join('');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    } catch {
      // fall through to individual sheets
    }
  }

  const out: Record<string, unknown> = {};
  for (const [sheetName, rows] of Object.entries(sheets)) {
    const key = TABLE_NAME_MAP[sheetName.trim()] || guessTableKey(rows[0] || []);
    if (!key) continue;
    if (key === 'classes' || key === 'feeTypes') {
      out[key] = rows
        .slice(1)
        .map((r) => (String(rows[0]?.[0] || '') === '0' ? r.join('') : String(r[0] ?? '')).trim())
        .filter(Boolean);
    } else {
      out[key] = rowsToRecords(rows);
    }
  }
  return out;
}

function parseSpreadsheetML(xmlText: string): Record<string, unknown[][]> {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const out: Record<string, unknown[][]> = {};
  doc.querySelectorAll('Worksheet').forEach((ws) => {
    const rows: unknown[][] = [];
    ws.querySelectorAll('Row').forEach((r) => {
      const a: unknown[] = [];
      let c = 0;
      r.querySelectorAll('Cell').forEach((cell) => {
        const ix = cell.getAttribute('ss:Index');
        if (ix) c = Number(ix) - 1;
        const d = cell.querySelector('Data');
        a[c++] = d ? d.textContent ?? '' : '';
      });
      rows.push(Array.from(a, (v) => v ?? ''));
    });
    out[ws.getAttribute('ss:Name') || ws.getAttribute('Name') || 'Sheet'] = rows;
  });
  return out;
}

function parseHTMLTables(htmlText: string): Record<string, unknown[][]> {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const out: Record<string, unknown[][]> = {};
  doc.querySelectorAll('table').forEach((tb, idx) => {
    out[`Table ${idx + 1}`] = Array.from(tb.rows).map((r) =>
      Array.from(r.cells).map((c) => (c.textContent || '').trim())
    );
  });
  return out;
}

async function inflateRaw(u8: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  await w.write(new Uint8Array(u8));
  await w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

export async function unzipEntries(buf: ArrayBuffer): Promise<Record<string, () => Promise<string>>> {
  const u = new Uint8Array(buf);
  const dv = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Invalid ZIP / XLSX file');
  const count = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const files: Record<string, () => Promise<string>> = {};

  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nameLen));
    const dataStart = localOffset + 30 + dv.getUint16(localOffset + 26, true) + dv.getUint16(localOffset + 28, true);
    const data = u.subarray(dataStart, dataStart + compSize);
    files[name] = async () => new TextDecoder().decode(method === 0 ? data : await inflateRaw(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

async function parseXLSX(buf: ArrayBuffer): Promise<Record<string, unknown[][]>> {
  const files = await unzipEntries(buf);
  const parseXml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
  const out: Record<string, unknown[][]> = {};
  const ss = files['xl/sharedStrings.xml']
    ? Array.from(parseXml(await files['xl/sharedStrings.xml']()).querySelectorAll('si')).map((si) =>
        Array.from(si.querySelectorAll('t'))
          .map((t) => t.textContent || '')
          .join('')
      )
    : [];

  const wb = parseXml(await files['xl/workbook.xml']());
  const rels = Array.from(parseXml(await files['xl/_rels/workbook.xml.rels']()).querySelectorAll('Relationship'));

  for (const sheetEl of Array.from(wb.querySelectorAll('sheet'))) {
    const rel = rels.find((r) => r.getAttribute('Id') === sheetEl.getAttribute('r:id'));
    if (!rel) continue;
    let target = (rel.getAttribute('Target') || '').replace(/^\//, '');
    target = target.startsWith('xl/') ? target : `xl/${target}`;
    if (!files[target]) continue;

    const rows: unknown[][] = [];
    parseXml(await files[target]())
      .querySelectorAll('row')
      .forEach((rowEl) => {
        const a: unknown[] = [];
        rowEl.querySelectorAll('c').forEach((cellEl) => {
          const colRef = (cellEl.getAttribute('r') || '').replace(/\d/g, '');
          const colIdx =
            colRef.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
          const t = cellEl.getAttribute('t');
          let val: string | undefined;
          if (t === 's') {
            val = ss[Number(cellEl.querySelector('v')?.textContent)];
          } else if (t === 'inlineStr') {
            val = Array.from(cellEl.querySelectorAll('t'))
              .map((x) => x.textContent || '')
              .join('');
          } else {
            val = cellEl.querySelector('v')?.textContent ?? '';
          }
          a[colIdx >= 0 ? colIdx : a.length] = val ?? '';
        });
        rows.push(Array.from(a, (v) => v ?? ''));
      });
    out[sheetEl.getAttribute('name') || 'Sheet'] = rows;
  }
  return out;
}

export interface ParsedBackupResult {
  kind: 'full' | 'partial';
  data: Partial<AcademyDB>;
  foundKeys: (keyof AcademyDB)[];
}

export async function parseUniversalBackup(
  file: Pick<File, 'name' | 'arrayBuffer'>,
  decryptCredentials?: { directorUsername: string; directorPassword: string }
): Promise<ParsedBackupResult> {
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  let obj: Record<string, unknown>;

  if (isCfbfContainer(u8)) {
    if (!decryptCredentials?.directorUsername?.trim() || !decryptCredentials?.directorPassword) {
      throw new EncryptedWorkbookError(
        'This Excel Vault file is encrypted. Enter Director Username and Director Password to unlock & restore.',
        'PASSWORD_REQUIRED'
      );
    }
    const dec = await decryptXlsxWithDirectorCredentials(
      u8,
      decryptCredentials.directorUsername,
      decryptCredentials.directorPassword
    );
    const plainBuf = dec.xlsxBytes.buffer.slice(
      dec.xlsxBytes.byteOffset,
      dec.xlsxBytes.byteOffset + dec.xlsxBytes.byteLength
    ) as ArrayBuffer;
    obj = sheetsToObject(await parseXLSX(plainBuf));
  } else if (u8.length >= 2 && u8[0] === 0x50 && u8[1] === 0x4b) {
    obj = sheetsToObject(await parseXLSX(buf));
  } else {
    const text = new TextDecoder().decode(buf).replace(/^\uFEFF/, '');
    const trimmed = text.trim();
    if (/id="vaultPayload"/i.test(trimmed) && /Director Encrypted Offline Vault/i.test(trimmed)) {
      throw new Error(
        'This is the standalone Encrypted Offline Vault HTML portal. Open it directly in any browser with Director Username + Password, or upload BFA_Director_Vault.xlsx to restore here.'
      );
    }
    if (trimmed.startsWith('{')) {
      obj = JSON.parse(trimmed) as Record<string, unknown>;
    } else if (/<Workbook[\s>]/i.test(trimmed)) {
      obj = sheetsToObject(parseSpreadsheetML(text));
    } else if (/<table[\s>]/i.test(trimmed)) {
      obj = sheetsToObject(parseHTMLTables(text));
    } else {
      const rows = parseCSV(text);
      const key = guessTableKey(rows[0] || []);
      if (!key) throw new Error('Unrecognized backup CSV columns');
      obj = { [key]: rowsToRecords(rows) };
    }
  }

  const foundKeys = Object.keys(obj || {}).filter((k) =>
    Array.isArray(obj[k])
  ) as (keyof AcademyDB)[];

  if (!foundKeys.length) {
    throw new Error('No recognizable institution tables found in file');
  }

  const isFull = ['students', 'admissions', 'attendance', 'exams', 'results', 'fees'].every((k) =>
    Array.isArray(obj[k])
  );

  return {
    kind: isFull ? 'full' : 'partial',
    data: obj as Partial<AcademyDB>,
    foundKeys,
  };
}

/* ===== vCard (.vcf) Generator for Parents ===== */
export function buildParentVCard(students: Student[], academyName = 'SmartCampus'): string {
  const org = (academyName || 'SmartCampus').trim() || 'SmartCampus';
  const blocks: string[] = [];
  for (const s of students) {
    const cleanPhone = String(s.phone || '').replace(/[^\d+]/g, '');
    if (!cleanPhone) continue;
    const fn = `${s.guardian || s.name} (${s.className || org} - ${s.name})`;
    blocks.push(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${fn}`,
        `TEL;TYPE=CELL:${cleanPhone}`,
        `ORG:${org}`,
        `NOTE:Student ID ${s.id}${s.rollNo ? ` | Roll ${s.rollNo}` : ''}`,
        'END:VCARD',
      ].join('\r\n')
    );
  }
  return blocks.join('\r\n');
}

/* ===== Canvas -> JPEG -> PDF Record Exporter ===== */
export type PdfTableKey = 'students' | 'admissions' | 'fees' | 'results' | 'exams';

export const RECORD_PDF_META: Record<
  PdfTableKey,
  { folder: string; label: string; filename: (db: AcademyDB, r: Record<string, unknown>) => string }
> = {
  students: {
    folder: 'Students',
    label: 'Student Record',
    filename: (_db, r) => `${r.name || 'Student'} - ${r.id}`,
  },
  admissions: {
    folder: 'Admissions',
    label: 'Admission Form',
    filename: (db, r) => {
      const st = db.students.find((s) => s.id === r.studentId);
      return `${st?.name || r.studentId} - Admission - ${r.id}`;
    },
  },
  fees: {
    folder: 'Payments',
    label: 'Fee Payment Receipt',
    filename: (db, r) => {
      const st = db.students.find((s) => s.id === r.studentId);
      return `${r.receiptNo || r.id} - ${st?.name || r.studentId}`;
    },
  },
  results: {
    folder: 'Results',
    label: 'Result Card',
    filename: (db, r) => {
      const st = db.students.find((s) => s.id === r.studentId);
      const ex = db.exams.find((e) => e.id === r.examId);
      return `${st?.name || r.studentId} - ${ex?.name || 'Exam'} - ${r.id}`;
    },
  },
  exams: {
    folder: 'Exams',
    label: 'Exam Schedule',
    filename: (_db, r) => `${r.name || 'Exam'} - ${r.className || ''} - ${r.id}`,
  },
};

export function sanitizeFilename(s: string): string {
  return String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 110);
}

function makePdfFromJpeg(jpg: Uint8Array, pw: number, ph: number): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const offs: number[] = [];
  let len = 0;

  const add = (b: string | Uint8Array) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(new Uint8Array(bytes));
    len += bytes.length;
  };

  add('%PDF-1.4\n');
  const obj = (n: number, body: string, stream?: string | Uint8Array) => {
    offs[n] = len;
    add(`${n} 0 obj\n${body}\n`);
    if (stream) {
      add('stream\n');
      add(stream);
      add('\nendstream\n');
    }
    add('endobj\n');
  };

  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  const cmd = 'q 595 0 0 842 0 0 cm /Im0 Do Q';
  obj(5, `<< /Length ${cmd.length} >>`, cmd);

  const xrefStart = len;
  add(
    'xref\n0 6\n0000000000 65535 f \n' +
      [1, 2, 3, 4, 5].map((n) => `${String(offs[n]).padStart(10, '0')} 00000 n \n`).join('') +
      `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  );

  return new Blob(parts, { type: 'application/pdf' });
}

export async function renderRecordPdf(
  db: AcademyDB,
  table: PdfTableKey,
  record: Student | Admission | FeePayment | ResultRecord | Exam
): Promise<Blob> {
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Canvas 2D context unavailable');

  const FONT = '"Segoe UI", Roboto, "Noto Sans", Arial, sans-serif';
  const studentName = (id: string) => db.students.find((s) => s.id === id)?.name || 'Unknown Student';
  const studentObj = (id: string) => db.students.find((s) => s.id === id);
  const examName = (id: string) => db.exams.find((e) => e.id === id)?.name || 'Exam';

  let title = '';
  let head = '';
  let sub = '';
  let items: [string, unknown][] = [];
  let subTable: { h: string[]; rows: unknown[][] } | null = null;
  let photoUrl = '';

  if (table === 'students') {
    const r = record as Student;
    title = 'Student Registration Record';
    head = r.name;
    sub = `${r.className || ''}${r.rollNo ? ` · Roll ${r.rollNo}` : ''}`;
    photoUrl = r.photo || '';
    items = [
      ['Student ID', r.id],
      ['Roll No', r.rollNo],
      ['Class / Grade', r.className],
      ['Guardian', r.guardian],
      ['Phone', r.phone],
      ['Date of Birth', r.dob],
      ['Gender', r.gender],
      ['Admission Date', r.date],
      ['Status', r.status],
      ['Address', r.address],
    ];
  } else if (table === 'admissions') {
    const r = record as Admission;
    const s = studentObj(r.studentId);
    title = 'Admission Form';
    head = studentName(r.studentId);
    sub = `${r.className || ''} · ${r.year || ''}`;
    items = [
      ['Admission ID', r.id],
      ['Student ID', r.studentId],
      ['Class / Course', r.className],
      ['Academic Year', r.year],
      ['Admission Date', r.date],
      ['Admission Fee', formatMoney(r.fee)],
      ['Total Fee', formatMoney(r.totalFee)],
      ['Status', r.status],
      ['Guardian', s?.guardian],
      ['Phone', s?.phone],
    ];
  } else if (table === 'fees') {
    const r = record as FeePayment;
    const s = studentObj(r.studentId);
    title = 'Fee Payment Receipt';
    head = `Receipt ${r.receiptNo || r.id}`;
    sub = `${formatMoney(r.amount)} received`;
    items = [
      ['Student', studentName(r.studentId)],
      ['Class / Grade', s?.className],
      ['Fee Type', r.type],
      ['Total Fee', r.totalFee !== undefined && r.totalFee !== '' ? formatMoney(r.totalFee) : 'Auto Structure'],
      ['Amount Paid', formatMoney(r.amount)],
      ['Payment Date', r.date],
      ['Method', r.method],
      ['Status', r.status],
      ['Notes', r.notes],
    ];
  } else if (table === 'results') {
    const r = record as ResultRecord;
    const s = studentObj(r.studentId);
    const pc = r.totalMarks > 0 ? ((100 * r.marks) / r.totalMarks).toFixed(1) : '';
    title = 'Result Card';
    head = studentName(r.studentId);
    sub = examName(r.examId);
    items = [
      ['Class / Grade', s?.className],
      ['Exam', examName(r.examId)],
      ['Date', r.date],
      ['Marks', `${r.marks} / ${r.totalMarks}`],
      ['Percentage', pc ? `${pc}%` : '—'],
      ['Grade', r.grade || (pc ? gradeFromPct(Number(pc)) : '—')],
    ];
    subTable = {
      h: ['Subject', 'Maximum', 'Obtained'],
      rows: (r.subjectMarks || []).map((x) => [x.subject, x.maxMarks, x.marks]),
    };
  } else {
    const r = record as Exam;
    title = 'Exam Schedule';
    head = r.name;
    sub = r.className || '';
    items = [
      ['Exam ID', r.id],
      ['Class / Grade', r.className],
      ['Date', r.date],
      ['Status', r.status],
      ['Total Marks', r.totalMarks],
    ];
    subTable = {
      h: ['Subject', 'Maximum Marks'],
      rows: (r.subjects || []).map((x) => [x.subject, x.marks]),
    };
  }

  const recordCf = (record as { customFields?: Record<string, unknown> }).customFields;
  if (recordCf && typeof recordCf === 'object') {
    const schemaDefs = (db.customFieldSchemas as Record<string, { key: string; label: string }[]> | undefined)?.[table] || [];
    const labelByKey = new Map(schemaDefs.map((f) => [f.key, f.label]));
    for (const [ck, cv] of Object.entries(recordCf)) {
      if (cv === undefined || cv === null || cv === '') continue;
      items.push([labelByKey.get(ck) || ck, typeof cv === 'boolean' ? (cv ? 'Yes' : 'No') : String(cv)]);
    }
  }

  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, '#1d4ed8');
  gr.addColorStop(1, '#4338ca');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, 230);

  g.fillStyle = '#ffffff';
  g.font = `800 58px ${FONT}`;
  g.fillText(db.securityConfig?.academyName || 'SMARTCAMPUS', 70, 108);
  g.font = `500 30px ${FONT}`;
  g.fillText(title, 70, 158);
  g.font = `400 22px ${FONT}`;
  g.fillText(new Date().toLocaleString(), 70, 198);
  g.textAlign = 'right';
  g.font = `600 24px ${FONT}`;
  g.fillText(String((record as { id?: string }).id || ''), W - 70, 108);
  g.textAlign = 'left';

  if (photoUrl) {
    await new Promise<void>((res) => {
      const im = new Image();
      im.onload = () => {
        g.save();
        g.beginPath();
        g.arc(W - 185, 290, 115, 0, Math.PI * 2);
        g.clip();
        g.drawImage(im, W - 300, 175, 230, 230);
        g.restore();
        g.lineWidth = 8;
        g.strokeStyle = '#ffffff';
        g.beginPath();
        g.arc(W - 185, 290, 115, 0, Math.PI * 2);
        g.stroke();
        res();
      };
      im.onerror = () => res();
      im.src = photoUrl;
    });
  }

  const wrapLines = (t: string, mw: number) => {
    const out: string[] = [];
    let line = '';
    for (const w of String(t).split(/\s+/)) {
      const test = line ? `${line} ${w}` : w;
      if (g.measureText(test).width > mw && line) {
        out.push(line);
        line = w;
      } else {
        line = test;
      }
    }
    out.push(line);
    return out.slice(0, 4);
  };

  const drawRoundRect = (x: number, y: number, w: number, hh: number, r: number, fill: string) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + hh, r);
    g.arcTo(x + w, y + hh, x, y + hh, r);
    g.arcTo(x, y + hh, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };

  let y = 320;
  g.fillStyle = '#0f172a';
  g.font = `800 52px ${FONT}`;
  g.fillText(wrapLines(head || '—', W - 140)[0], 70, y);
  g.fillStyle = '#2563eb';
  g.font = `600 30px ${FONT}`;
  g.fillText(sub || '', 70, y + 48);
  y += 100;

  const cw = 525;
  const gp = 40;
  let col = 0;
  let top = y;
  let rh = 0;
  const flush = () => {
    y = top + rh + 22;
    top = y;
    rh = 0;
    col = 0;
  };

  for (const [label, v0] of items) {
    const val = String(v0 ?? '').trim() || '—';
    g.font = `600 28px ${FONT}`;
    const wide = val.length > 38;
    if (wide && col === 1) flush();
    const w = wide ? cw * 2 + gp : cw;
    const lines = wrapLines(val, w - 44);
    const hh = 74 + lines.length * 36;
    const x = 70 + (wide ? 0 : col * (cw + gp));
    drawRoundRect(x, top, w, hh, 16, '#f1f5f9');
    g.fillStyle = '#64748b';
    g.font = `600 19px ${FONT}`;
    g.fillText(label.toUpperCase(), x + 22, top + 36);
    g.fillStyle = '#0f172a';
    g.font = `600 28px ${FONT}`;
    lines.forEach((ln, idx) => g.fillText(ln, x + 22, top + 72 + idx * 36));
    rh = Math.max(rh, hh);
    if (wide) flush();
    else {
      col++;
      if (col === 2) flush();
    }
  }
  if (col === 1) flush();

  if (subTable && subTable.rows.length > 0) {
    y += 10;
    const n = subTable.h.length;
    const cwid = (W - 140) / n;
    drawRoundRect(70, y, W - 140, 56, 10, '#1d4ed8');
    g.fillStyle = '#ffffff';
    g.font = `700 24px ${FONT}`;
    subTable.h.forEach((hText, i) => g.fillText(hText, 90 + i * cwid, y + 37));
    y += 56;
    subTable.rows.slice(0, 16).forEach((row, ri) => {
      g.fillStyle = ri % 2 ? '#ffffff' : '#f8fafc';
      g.fillRect(70, y, W - 140, 54);
      g.fillStyle = '#0f172a';
      g.font = `500 26px ${FONT}`;
      row.forEach((cellVal, i) => g.fillText(String(cellVal ?? ''), 90 + i * cwid, y + 36));
      y += 54;
    });
  }

  g.strokeStyle = '#cbd5e1';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(70, H - 120);
  g.lineTo(W - 70, H - 120);
  g.stroke();
  g.fillStyle = '#64748b';
  g.font = `400 22px ${FONT}`;
  g.fillText(`Generated by ${db.securityConfig?.academyName || 'SmartCampus'} Management System`, 70, H - 78);
  g.textAlign = 'right';
  g.fillText(`Record ${(record as { id?: string }).id || ''}`, W - 70, H - 78);

  const jpegBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
  if (!jpegBlob) throw new Error('Could not encode PDF page');
  const jpg = new Uint8Array(await jpegBlob.arrayBuffer());
  return makePdfFromJpeg(jpg, W, H);
}

/* ===== Automatic Folder Sync (File System Access API + IndexedDB) ===== */
const IDB_NAME = 'bfaFiles';
const IDB_STORE = 'handles';
const IDB_KEY = 'backupDir';

type DirHandleLike = FileSystemDirectoryHandle;

function openHandleDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getStoredFolderHandle(): Promise<DirHandleLike | null> {
  try {
    const idb = await openHandleDB();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as DirHandleLike) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function storeFolderHandle(handle: DirHandleLike | null): Promise<void> {
  try {
    const idb = await openHandleDB();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const req = handle
        ? tx.objectStore(IDB_STORE).put(handle, IDB_KEY)
        : tx.objectStore(IDB_STORE).delete(IDB_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore storage errors
  }
}

export async function pickBackupFolder(): Promise<DirHandleLike> {
  const picker = (window as unknown as { showDirectoryPicker?: (opts?: { mode?: string }) => Promise<DirHandleLike> })
    .showDirectoryPicker;
  if (!picker) {
    throw new Error('Folder sync requires Chrome or Edge outside a restricted iframe.');
  }
  const dir = await picker({ mode: 'readwrite' });
  await storeFolderHandle(dir);
  return dir;
}

export async function clearStoredFolderHandle(): Promise<void> {
  await storeFolderHandle(null);
}

export async function syncToBackupFolder(
  dir: DirHandleLike,
  db: AcademyDB
): Promise<{ workbookOk: boolean; jsonOk: boolean; recreated: boolean }> {
  const permHost = dir as unknown as {
    queryPermission?: (opts: { mode: string }) => Promise<string>;
    requestPermission?: (opts: { mode: string }) => Promise<string>;
  };
  if (permHost.queryPermission && (await permHost.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if (permHost.requestPermission && (await permHost.requestPermission({ mode: 'readwrite' })) !== 'granted') {
      throw new Error('Permission denied for backup folder');
    }
  }

  let jsonOk = false;
  let workbookOk = false;
  let recreated = false;

  const jsonFile = await dir.getFileHandle('BFA_Academy_Backup.json', { create: true });
  const jw = await jsonFile.createWritable();
  await jw.write(JSON.stringify(db, null, 2));
  await jw.close();
  jsonOk = true;

  try {
    try {
      await dir.getFileHandle('BFA_Academy_Database.xlsx', { create: false });
    } catch {
      recreated = true;
    }
    const xlBlob = buildXlsxBlob(db, true);
    const liveFile = await dir.getFileHandle('BFA_Academy_Database.xlsx', { create: true });
    const lw = await liveFile.createWritable();
    await lw.write(xlBlob);
    await lw.close();

    const dataFile = await dir.getFileHandle('BFA_Academy_Data.xlsx', { create: true });
    const xw = await dataFile.createWritable();
    await xw.write(xlBlob);
    await xw.close();
    workbookOk = true;
  } catch {
    workbookOk = false;
  }

  return { workbookOk, jsonOk, recreated };
}

export async function syncEncryptedDirectoryHandle(
  dir: DirHandleLike,
  xlsxBytes: Uint8Array,
  portalHtml?: string
): Promise<{ workbookOk: boolean; portalOk: boolean; recreated: boolean }> {
  const permHost = dir as unknown as {
    queryPermission?: (opts: { mode: string }) => Promise<string>;
    requestPermission?: (opts: { mode: string }) => Promise<string>;
  };
  if (permHost.queryPermission && (await permHost.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if (permHost.requestPermission && (await permHost.requestPermission({ mode: 'readwrite' })) !== 'granted') {
      throw new Error('Permission denied for Director Vault folder');
    }
  }

  let recreated = false;
  let workbookOk = false;
  let portalOk = false;

  try {
    try {
      await dir.getFileHandle('BFA_Director_Vault.xlsx', { create: false });
    } catch {
      recreated = true;
    }
    const copy = new Uint8Array(xlsxBytes.byteLength);
    copy.set(xlsxBytes);
    const fh = await dir.getFileHandle('BFA_Director_Vault.xlsx', { create: true });
    const wr = await fh.createWritable();
    await wr.write(new Blob([copy.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    await wr.close();
    workbookOk = true;
  } catch {
    workbookOk = false;
  }

  if (portalHtml) {
    try {
      const ph = await dir.getFileHandle('BFA_Director_Vault_Portal.html', { create: true });
      const pw = await ph.createWritable();
      await pw.write(new Blob([portalHtml], { type: 'text/html;charset=utf-8' }));
      await pw.close();
      portalOk = true;
    } catch {
      portalOk = false;
    }
  }

  return { workbookOk, portalOk, recreated };
}

export interface LiveExcelSyncResult {
  ok: boolean;
  destination: 'desktop' | 'folder' | 'server' | 'none';
  path?: string;
  recreated: boolean;
}

export async function syncLiveExcelDestination(
  db: AcademyDB,
  folderHandle?: DirHandleLike | null
): Promise<LiveExcelSyncResult> {
  const bytes = buildXlsxUint8Array(db, true);
  let recreated = false;
  let destination: LiveExcelSyncResult['destination'] = 'none';
  let resolvedPath: string | undefined;

  if (typeof window !== 'undefined' && window.bfaDesktop?.writeLiveExcel) {
    try {
      const base64 = uint8ToBase64(bytes);
      const res = await window.bfaDesktop.writeLiveExcel(base64, 'BFA_Academy_Database.xlsx');
      if (res.ok) {
        destination = 'desktop';
        resolvedPath = res.path;
        recreated = Boolean(res.recreated);
      }
    } catch {
      // fall through
    }
  }

  // Only write legacy plaintext folder files if Director Encrypted Vault is NOT enabled for this workspace
  if (folderHandle && !db.securityConfig?.directorVaultMeta?.enabled) {
    try {
      const fRes = await syncToBackupFolder(folderHandle, db);
      if (fRes.workbookOk) {
        if (destination === 'none') {
          destination = 'folder';
          resolvedPath = `${folderHandle.name}/BFA_Academy_Database.xlsx`;
        }
        recreated = recreated || fRes.recreated;
      }
    } catch {
      // ignore folder permission loss in background sync
    }
  }

  if (typeof window !== 'undefined' && !window.location.protocol.startsWith('file')) {
    try {
      const base64 = uint8ToBase64(bytes);
      const resp = await fetch('/api/excel/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workbookBase64: base64 }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { ok?: boolean; path?: string; recreated?: boolean };
        if (data.ok) {
          if (destination === 'none') {
            destination = 'server';
            resolvedPath = data.path || 'exports/BFA_Academy_Database.xlsx';
          }
          recreated = recreated || Boolean(data.recreated);
        }
      }
    } catch {
      // offline/static mode
    }

    // If Director Encrypted Vault is active & Chrome/Edge folderHandle is linked, mirror already-encrypted files into folderHandle
    if (folderHandle && db.securityConfig?.directorVaultMeta?.enabled) {
      try {
        const [xResp, hResp] = await Promise.all([
          fetch('/api/director-vault/download?file=xlsx'),
          fetch('/api/director-vault/download?file=html'),
        ]);
        if (xResp.ok) {
          const xBytes = new Uint8Array(await xResp.arrayBuffer());
          const hHtml = hResp.ok ? await hResp.text() : undefined;
          const eRes = await syncEncryptedDirectoryHandle(folderHandle, xBytes, hHtml);
          if (eRes.workbookOk) {
            destination = 'folder';
            resolvedPath = `${folderHandle.name}/BFA_Director_Vault.xlsx`;
            recreated = recreated || eRes.recreated;
          }
        }
      } catch {
        // ignore transient folder mirror errors
      }
    }
  }

  return {
    ok: destination !== 'none',
    destination,
    path: resolvedPath,
    recreated,
  };
}
