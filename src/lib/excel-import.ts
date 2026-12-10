import * as XLSX from 'xlsx';

export interface ParsedClassroomRow {
  name: string;
  capacity: number;
  building: string;
}

export interface ParsedFacultyRow {
  name: string;
  contactNumber: string;
  email: string;
}

export interface ParsedLabRow {
  name: string;
  capacity: number;
  location: string;
}

export interface ExcelParseResult<T> {
  valid: boolean;
  errors: string[];
  records: T[];
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function cleanCellString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parsePositiveInt(value: unknown): number | null {
  const raw = cleanCellString(value);
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) return null;
  return num;
}

async function readSheetRows(file: File): Promise<unknown[][]> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];
  const sheet = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false }) as unknown[][];
}

function locateColumns(
  rows: unknown[][],
  schema: Record<string, string[]>
): { headerRowIdx: number; colMap: Record<string, number> } | null {
  const maxScan = Math.min(10, rows.length);
  const keys = Object.keys(schema);

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] || [];
    const normalizedRow = row.map(normalizeHeader);
    const colMap: Record<string, number> = {};

    for (const key of keys) {
      const aliases = schema[key];
      const idx = normalizedRow.findIndex((cell) => aliases.includes(cell));
      if (idx !== -1) {
        colMap[key] = idx;
      }
    }

    if (Object.keys(colMap).length === keys.length) {
      return { headerRowIdx: r, colMap };
    }
  }

  return null;
}

function areMappedColsEmpty(row: unknown[], colMap: Record<string, number>): boolean {
  return Object.values(colMap).every((idx) => cleanCellString(row[idx]) === '');
}

export async function parseClassroomExcel(file: File): Promise<ExcelParseResult<ParsedClassroomRow>> {
  const rows = await readSheetRows(file);
  if (rows.length === 0) {
    return { valid: false, errors: ['The uploaded Excel file is empty.'], records: [] };
  }

  const located = locateColumns(rows, {
    className: ['classname', 'classroomname', 'roomname', 'room', 'name'],
    capacity: ['capacity', 'seatingcapacity', 'seats'],
    location: ['location', 'building', 'floor', 'buildingfloor'],
  });

  if (!located) {
    return {
      valid: false,
      errors: ['Missing required columns. Expected headers: Class Name, Capacity, Location.'],
      records: [],
    };
  }

  const { headerRowIdx, colMap } = located;
  const records: ParsedClassroomRow[] = [];
  const errors: string[] = [];

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (areMappedColsEmpty(row, colMap)) continue;

    const rowNum = r + 1;
    const name = cleanCellString(row[colMap.className]);
    const capacity = parsePositiveInt(row[colMap.capacity]);
    const location = cleanCellString(row[colMap.location]);

    if (!name) errors.push(`Row ${rowNum}: Class Name is required.`);
    if (capacity === null) errors.push(`Row ${rowNum}: Capacity must be a positive whole number.`);
    if (!location) errors.push(`Row ${rowNum}: Location is required.`);

    if (name && capacity !== null && location) {
      records.push({ name, capacity, building: location });
    }
  }

  if (records.length === 0 && errors.length === 0) {
    errors.push('No classroom data rows found beneath the header row.');
  }

  return { valid: errors.length === 0, errors: errors.slice(0, 10), records };
}

export async function parseFacultyExcel(file: File): Promise<ExcelParseResult<ParsedFacultyRow>> {
  const rows = await readSheetRows(file);
  if (rows.length === 0) {
    return { valid: false, errors: ['The uploaded Excel file is empty.'], records: [] };
  }

  const located = locateColumns(rows, {
    name: ['name', 'facultyname', 'fullname', 'teachername'],
    contactNumber: ['contactnumber', 'contactno', 'contact', 'phone', 'phonenumber', 'mobile', 'mobilenumber', 'mobno'],
    email: ['emailid', 'email', 'emailaddress', 'mail', 'mailid'],
  });

  if (!located) {
    return {
      valid: false,
      errors: ['Missing required columns. Expected headers: Sr. No. (optional), Name, Contact No., Email Id.'],
      records: [],
    };
  }

  const { headerRowIdx, colMap } = located;
  const records: ParsedFacultyRow[] = [];
  const errors: string[] = [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (areMappedColsEmpty(row, colMap)) continue;

    const rowNum = r + 1;
    const name = cleanCellString(row[colMap.name]);
    const contactNumber = cleanCellString(row[colMap.contactNumber]);
    const email = cleanCellString(row[colMap.email]);

    if (!name) errors.push(`Row ${rowNum}: Name is required.`);
    if (email && !emailRegex.test(email)) {
      errors.push(`Row ${rowNum}: Invalid Email format ("${email}").`);
    }

    if (name && (!email || emailRegex.test(email))) {
      records.push({ name, contactNumber, email });
    }
  }

  if (records.length === 0 && errors.length === 0) {
    errors.push('No faculty data rows found beneath the header row.');
  }

  return { valid: errors.length === 0, errors: errors.slice(0, 10), records };
}

export async function parseLabExcel(file: File): Promise<ExcelParseResult<ParsedLabRow>> {
  const rows = await readSheetRows(file);
  if (rows.length === 0) {
    return { valid: false, errors: ['The uploaded Excel file is empty.'], records: [] };
  }

  const located = locateColumns(rows, {
    labName: ['labname', 'laboratoryname', 'name', 'lab'],
    capacity: ['capacity', 'workstations', 'systems', 'seats'],
    location: ['location', 'building', 'floor', 'wing'],
  });

  if (!located) {
    return {
      valid: false,
      errors: ['Missing required columns. Expected headers: Lab Name, Capacity, Location.'],
      records: [],
    };
  }

  const { headerRowIdx, colMap } = located;
  const records: ParsedLabRow[] = [];
  const errors: string[] = [];

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (areMappedColsEmpty(row, colMap)) continue;

    const rowNum = r + 1;
    const name = cleanCellString(row[colMap.labName]);
    const capacity = parsePositiveInt(row[colMap.capacity]);
    const location = cleanCellString(row[colMap.location]);

    if (!name) errors.push(`Row ${rowNum}: Lab Name is required.`);
    if (capacity === null) errors.push(`Row ${rowNum}: Capacity must be a positive whole number.`);
    if (!location) errors.push(`Row ${rowNum}: Location is required.`);

    if (name && capacity !== null && location) {
      records.push({ name, capacity, location });
    }
  }

  if (records.length === 0 && errors.length === 0) {
    errors.push('No lab data rows found beneath the header row.');
  }

  return { valid: errors.length === 0, errors: errors.slice(0, 10), records };
}
