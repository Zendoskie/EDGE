import * as XLSX from 'xlsx';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { classifyGradeInput, gradeCellKey, type GradeChange } from '@/lib/gradebook';

export type GradebookExcelActivity = {
  id: string;
  title: string;
  type: string;
  maxScore: number;
};

export type GradebookExcelStudent = {
  /** School-issued student ID shown in the Excel file (used for matching). */
  studentId: string;
  fullName: string;
  /** Auth user id used as submissions.student_id. */
  userId: string;
};

export type GradebookExcelScores = Readonly<Record<string, number | null>>;

export type GradebookImportError = {
  /** 1-based Excel row number. */
  row: number;
  message: string;
};

export type GradebookMaxScoreChange = {
  activityId: string;
  title: string;
  from: number;
  to: number;
};

export type GradebookImportResult = {
  changes: GradeChange[];
  maxScoreChanges: GradebookMaxScoreChange[];
  unchanged: number;
  errors: GradebookImportError[];
  unknownColumns: string[];
  matchedStudents: number;
  totalRows: number;
  mappedActivities: number;
};

const GRADES_SHEET = 'Grades';
const INSTRUCTIONS_SHEET = 'Instructions';
const META_SHEET = 'EDGE-Meta';
const HEADER_ROW = 1;
const TYPE_ROW = 2;
const MAX_SCORE_ROW = 3;
const FIRST_DATA_ROW = 4;
const STUDENT_ID_COL = 0;
const STUDENT_NAME_COL = 1;
const FIRST_ACTIVITY_COL = 2;
const FROZEN_COLUMNS = 2;
const FROZEN_ROWS = 3;
export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_SHEETS = 10;

function normalizeText(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeStudentId(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, '').toLowerCase();
}

function displayCell(value: unknown): string {
  return String(value ?? '').trim();
}

function highestSavedScore(scores: GradebookExcelScores, activityId: string): number | null {
  const suffix = `::${activityId}`;
  let highest: number | null = null;
  for (const [key, value] of Object.entries(scores)) {
    if (value == null || !key.endsWith(suffix)) continue;
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) continue;
    if (highest == null || numeric > highest) highest = numeric;
  }
  return highest;
}

export function gradebookTemplateFilename(subjectCode: string, date = new Date()): string {
  const code = subjectCode.trim().replace(/[^A-Za-z0-9._-]+/g, '-') || 'subject';
  return `EDGE-${code}-grades-${date.toISOString().slice(0, 10)}.xlsx`;
}

/**
 * Builds the EDGE grade workbook. The visible `Grades` sheet is the only part
 * instructors edit; the hidden `EDGE-Meta` sheet lets the parser survive renamed
 * headers and tells it which assessment each column belongs to.
 */
export function buildGradebookWorkbook(input: {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  activities: GradebookExcelActivity[];
  students: GradebookExcelStudent[];
  scores: GradebookExcelScores;
  generatedAt?: Date;
}): XLSX.WorkBook {
  const header = ['Student ID', 'Student Name', ...input.activities.map((activity) => activity.title)];
  const typeRow = ['# Type', '', ...input.activities.map((activity) => activity.type)];
  const maxRow = ['# Max Score', '', ...input.activities.map((activity) => activity.maxScore)];

  const rows: Array<Array<string | number>> = [header, typeRow, maxRow];
  for (const student of input.students) {
    const row: Array<string | number> = [student.studentId, student.fullName];
    for (const activity of input.activities) {
      const score = input.scores[gradeCellKey(student.userId, activity.id)];
      row.push(score == null ? '' : Number(score));
    }
    rows.push(row);
  }

  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 26 },
    ...input.activities.map(() => ({ wch: 22 })),
  ];

  // Keep Student ID cells as text so Excel does not turn 00123 into 123.
  for (let rowIndex = 1; rowIndex < rows.length; rowIndex++) {
    const address = XLSX.utils.encode_cell({ r: rowIndex, c: STUDENT_ID_COL });
    const cell = worksheet[address];
    if (cell) {
      cell.t = 's';
      cell.z = '@';
    }
  }

  const lastRow = Math.max(rows.length - 1, MAX_SCORE_ROW - 1);
  const lastCol = Math.max(FIRST_ACTIVITY_COL + input.activities.length - 1, STUDENT_NAME_COL);
  worksheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: HEADER_ROW - 1, c: 0 },
      e: { r: lastRow, c: lastCol },
    }),
  };

  const generatedAt = input.generatedAt ?? new Date();
  const subjectLabel = [input.subjectCode, input.subjectName].filter((part) => part.trim() !== '').join(' — ');

  const instructions = XLSX.utils.aoa_to_sheet([
    ['EDGE gradebook import', ''],
    ['Subject', subjectLabel],
    ['Generated', generatedAt.toISOString()],
    ['', ''],
    ['How to use this file', ''],
    ['1', 'Edit the Grades sheet only. Do not rename the Student ID or Student Name columns.'],
    ['2', 'Enter points, not percentages. Blank cells are ignored and never clear existing grades.'],
    ['3', 'Edit the # Max Score row to change an assessment total.'],
    ['4', 'Keep Student ID as text so leading zeros are preserved.'],
    ['5', 'Upload the saved file from the gradebook. Rows with errors are listed before anything is saved.'],
    ['', ''],
    ['Note', 'The hidden EDGE-Meta sheet maps each column to an assessment. Keep it in the file.'],
  ]);
  instructions['!cols'] = [{ wch: 26 }, { wch: 100 }];

  const metaRows: Array<Array<string | number>> = [
    ['Column Index', 'Activity ID', 'Title', 'Type', 'Max Score', 'Subject ID', 'Subject Code', 'Subject Name', 'Generated At'],
    ...input.activities.map((activity, index) => [
      FIRST_ACTIVITY_COL + index,
      activity.id,
      activity.title,
      activity.type,
      activity.maxScore,
      input.subjectId,
      input.subjectCode,
      input.subjectName,
      generatedAt.toISOString(),
    ]),
  ];
  const metaSheet = XLSX.utils.aoa_to_sheet(metaRows);
  metaSheet['!cols'] = [
    { wch: 13 }, { wch: 38 }, { wch: 30 }, { wch: 16 }, { wch: 10 },
    { wch: 38 }, { wch: 16 }, { wch: 30 }, { wch: 24 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, GRADES_SHEET);
  XLSX.utils.book_append_sheet(workbook, instructions, INSTRUCTIONS_SHEET);
  XLSX.utils.book_append_sheet(workbook, metaSheet, META_SHEET);
  workbook.Workbook = {
    Sheets: [{ Hidden: 0 }, { Hidden: 0 }, { Hidden: 1 }],
    // SheetJS writes activeTab, but its published types only declare RTL.
    Views: [{ activeTab: 0 } as XLSX.WBView & { activeTab: number }],
  };
  workbook.Props = {
    Title: `EDGE gradebook — ${subjectLabel || input.subjectId}`,
    Subject: subjectLabel,
    Author: 'EDGE',
    CreatedDate: generatedAt,
  };

  return workbook;
}

export function workbookToArrayBuffer(workbook: XLSX.WorkBook): ArrayBuffer {
  const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return data;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * SheetJS Community Edition does not write frozen panes, so the pane element is
 * injected into the generated worksheet XML after the workbook is zipped.
 */
export function applyFrozenPane(
  data: ArrayBuffer | Uint8Array,
  sheetName: string,
  xSplit: number,
  ySplit: number,
): Uint8Array {
  const files = unzipSync(new Uint8Array(data));
  const workbookXml = files['xl/workbook.xml'];
  const relsXml = files['xl/_rels/workbook.xml.rels'];
  if (!workbookXml || !relsXml) return new Uint8Array(data);

  const workbookText = strFromU8(workbookXml);
  const relsText = strFromU8(relsXml);

  let relationshipId: string | null = null;
  for (const match of workbookText.matchAll(/<sheet\b[^>]*>/g)) {
    const tag = match[0];
    const name = /\bname="([^"]*)"/.exec(tag)?.[1];
    const rid = /\br:id="([^"]*)"/.exec(tag)?.[1];
    if (name === sheetName && rid) {
      relationshipId = rid;
      break;
    }
  }
  if (!relationshipId) return new Uint8Array(data);

  let target: string | null = null;
  for (const match of relsText.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = match[0];
    if (!new RegExp(`\\bId="${escapeRegExp(relationshipId)}"`).test(tag)) continue;
    target = /\bTarget="([^"]*)"/.exec(tag)?.[1] ?? null;
    break;
  }
  if (!target) return new Uint8Array(data);

  const worksheetPath = `xl/${target.replace(/^\/+/, '').replace(/^xl\//, '')}`;
  const sheetFile = files[worksheetPath];
  if (!sheetFile) return new Uint8Array(data);

  const sheetXml = strFromU8(sheetFile);
  if (/<pane\b/.test(sheetXml)) return new Uint8Array(data);

  const topLeftCell = XLSX.utils.encode_cell({ r: ySplit, c: xSplit });
  const pane = `<pane xSplit="${xSplit}" ySplit="${ySplit}" topLeftCell="${topLeftCell}" activePane="bottomRight" state="frozen"/>`;

  let nextXml: string;
  const selfClosing = sheetXml.match(/<sheetView\b[^>]*\/>/);
  if (selfClosing) {
    nextXml = sheetXml.replace(selfClosing[0], `${selfClosing[0].slice(0, -2)}>${pane}</sheetView>`);
  } else {
    const open = sheetXml.match(/<sheetView\b[^>]*>/);
    if (!open) return new Uint8Array(data);
    nextXml = sheetXml.replace(open[0], `${open[0]}${pane}`);
  }

  files[worksheetPath] = strToU8(nextXml);
  return zipSync(files);
}

export function downloadGradebookTemplate(
  input: Parameters<typeof buildGradebookWorkbook>[0],
): string {
  const filename = gradebookTemplateFilename(input.subjectCode);
  const buffer = workbookToArrayBuffer(buildGradebookWorkbook(input));
  const withFrozenHeader = applyFrozenPane(buffer, GRADES_SHEET, FROZEN_COLUMNS, FROZEN_ROWS);
  const blob = new Blob([withFrozenHeader as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
  return filename;
}

type MetaColumn = { columnIndex: number; activityId: string; title: string };

function readMetaColumns(workbook: XLSX.WorkBook): Map<number, MetaColumn> {
  const meta = new Map<number, MetaColumn>();
  const sheet = workbook.Sheets[META_SHEET];
  if (!sheet) return meta;

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  if (rows.length < 2) return meta;

  const header = rows[0].map((cell) => normalizeText(cell));
  const indexAt = (name: string) => header.indexOf(normalizeText(name));
  const columnIndexAt = indexAt('Column Index');
  const activityIdAt = indexAt('Activity ID');
  const titleAt = indexAt('Title');
  if (columnIndexAt < 0 || activityIdAt < 0) return meta;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rawIndex = row[columnIndexAt];
    const columnIndex = Number(rawIndex);
    const activityId = displayCell(row[activityIdAt]);
    if (!Number.isInteger(columnIndex) || columnIndex < FIRST_ACTIVITY_COL || !activityId) continue;
    meta.set(columnIndex, {
      columnIndex,
      activityId,
      title: titleAt >= 0 ? displayCell(row[titleAt]) : '',
    });
  }
  return meta;
}

function readMetaSubjectId(workbook: XLSX.WorkBook): string | null {
  const sheet = workbook.Sheets[META_SHEET];
  if (!sheet) return null;

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  if (rows.length < 2) return null;

  const header = rows[0].map((cell) => normalizeText(cell));
  const subjectIdAt = header.indexOf(normalizeText('Subject ID'));
  if (subjectIdAt < 0) return null;

  for (let i = 1; i < rows.length; i++) {
    const value = displayCell(rows[i][subjectIdAt]);
    if (value) return value;
  }
  return null;
}

/**
 * Parses an uploaded EDGE grade workbook. Blank cells are skipped (never clear a
 * grade); invalid cells and unknown students/columns are reported and skipped.
 */
export function parseGradebookWorkbook(
  data: ArrayBuffer | Uint8Array,
  ctx: {
    activities: GradebookExcelActivity[];
    students: GradebookExcelStudent[];
    savedScores: GradebookExcelScores;
    subjectId?: string;
  },
): GradebookImportResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    throw new Error(`This file is larger than ${MAX_IMPORT_BYTES / (1024 * 1024)} MB. Split it into smaller files.`);
  }
  const workbook = XLSX.read(bytes, {
    type: 'array',
    sheetRows: FIRST_DATA_ROW + MAX_IMPORT_ROWS + 1,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
  });
  if (workbook.SheetNames.length > MAX_IMPORT_SHEETS) {
    throw new Error(`This workbook has more than ${MAX_IMPORT_SHEETS} sheets. Remove unused sheets and try again.`);
  }
  const sheet = workbook.Sheets[GRADES_SHEET] ?? workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('The workbook has no worksheets.');

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  const header = rows[0] ?? [];
  if (normalizeText(header[STUDENT_ID_COL]) !== 'student id'
    || normalizeText(header[STUDENT_NAME_COL]) !== 'student name') {
    throw new Error('This is not an EDGE grade template. Download a fresh template and try again.');
  }

  const activitiesByTitle = new Map<string, GradebookExcelActivity>();
  for (const activity of ctx.activities) {
    activitiesByTitle.set(normalizeText(activity.title), activity);
  }
  const activitiesById = new Map(ctx.activities.map((activity) => [activity.id, activity]));
  const meta = readMetaColumns(workbook);
  if (ctx.subjectId) {
    const metaSubjectId = readMetaSubjectId(workbook);
    if (metaSubjectId && metaSubjectId !== ctx.subjectId) {
      throw new Error(
        'This file was downloaded for a different subject. Download a fresh template for this subject and try again.',
      );
    }
  }
  const studentsById = new Map<string, GradebookExcelStudent>();
  for (const student of ctx.students) {
    studentsById.set(normalizeStudentId(student.studentId), student);
  }

  const columnActivity = new Map<number, GradebookExcelActivity>();
  const unknownColumns: string[] = [];
  const usedActivityIds = new Set<string>();

  const lastColumn = Math.max(header.length, ...rows.map((row) => row.length)) - 1;
  for (let column = FIRST_ACTIVITY_COL; column <= lastColumn; column++) {
    const title = displayCell(header[column]);
    const fromMeta = meta.get(column);
    const metaActivity = fromMeta ? activitiesById.get(fromMeta.activityId) : undefined;
    const titledActivity = title ? activitiesByTitle.get(normalizeText(title)) : undefined;
    const activity = titledActivity ?? metaActivity;

    if (!activity) {
      if (title) unknownColumns.push(title);
      continue;
    }
    if (usedActivityIds.has(activity.id)) {
      unknownColumns.push(`${title || activity.title} (duplicate column)`);
      continue;
    }
    usedActivityIds.add(activity.id);
    columnActivity.set(column, activity);
  }

  const errors: GradebookImportError[] = [];
  const maxScoreRow = rows[MAX_SCORE_ROW - 1] ?? [];
  const maxScoreChanges: GradebookMaxScoreChange[] = [];
  const effectiveMaxScore = new Map<string, number>();
  const blockedActivityIds = new Set<string>();

  for (const [column, activity] of columnActivity) {
    const rawMax = maxScoreRow[column];
    if (rawMax == null || displayCell(rawMax) === '') {
      effectiveMaxScore.set(activity.id, activity.maxScore);
      continue;
    }

    const nextMax = Number(String(rawMax).trim());
    if (!Number.isFinite(nextMax) || nextMax <= 0) {
      errors.push({
        row: MAX_SCORE_ROW,
        message: `${activity.title}: max score must be a number greater than 0.`,
      });
      blockedActivityIds.add(activity.id);
      continue;
    }
    if (nextMax === Number(activity.maxScore)) {
      effectiveMaxScore.set(activity.id, activity.maxScore);
      continue;
    }

    const highest = highestSavedScore(ctx.savedScores, activity.id);
    if (highest != null && highest > nextMax) {
      errors.push({
        row: MAX_SCORE_ROW,
        message: `${activity.title}: cannot lower the max score to ${nextMax} because a saved score is ${highest}. Grades in this column were skipped.`,
      });
      blockedActivityIds.add(activity.id);
      continue;
    }

    effectiveMaxScore.set(activity.id, nextMax);
    maxScoreChanges.push({
      activityId: activity.id,
      title: activity.title,
      from: activity.maxScore,
      to: nextMax,
    });
  }

  for (const [column, activity] of columnActivity) {
    if (blockedActivityIds.has(activity.id)) columnActivity.delete(column);
  }

  const changes: GradeChange[] = [];
  const changeKeys = new Set<string>();
  const seenStudents = new Map<string, number>();
  let unchanged = 0;
  let matchedStudents = 0;
  let totalRows = 0;

  const lastDataIndex = Math.min(rows.length - 1, FIRST_DATA_ROW - 1 + MAX_IMPORT_ROWS);
  if (rows.length - (FIRST_DATA_ROW - 1) > MAX_IMPORT_ROWS) {
    errors.push({
      row: FIRST_DATA_ROW + MAX_IMPORT_ROWS,
      message: `Only the first ${MAX_IMPORT_ROWS} student rows are imported. Split the file into smaller batches.`,
    });
  }

  for (let rowIndex = FIRST_DATA_ROW - 1; rowIndex <= lastDataIndex; rowIndex++) {
    const row = rows[rowIndex] ?? [];
    const isBlank = row.every((cell) => displayCell(cell) === '');
    if (isBlank) continue;

    const excelRow = rowIndex + 1;
    const rawStudentId = row[STUDENT_ID_COL];
    const normalizedStudentId = normalizeStudentId(rawStudentId);
    if (!normalizedStudentId) {
      errors.push({ row: excelRow, message: 'Student ID is blank.' });
      continue;
    }

    const student = studentsById.get(normalizedStudentId);
    if (!student) {
      errors.push({
        row: excelRow,
        message: `Student ID "${displayCell(rawStudentId)}" is not an active student in this subject.`,
      });
      continue;
    }

    const firstSeen = seenStudents.get(normalizedStudentId);
    if (firstSeen != null) {
      errors.push({ row: excelRow, message: `Duplicate student ID (already listed in row ${firstSeen}).` });
      continue;
    }

    const rawName = displayCell(row[STUDENT_NAME_COL]);
    if (rawName && normalizeText(rawName) !== normalizeText(student.fullName)) {
      errors.push({
        row: excelRow,
        message: `Student ID "${displayCell(rawStudentId)}" belongs to ${student.fullName}, but this row says "${rawName}". Grades for this row were skipped; fix the name or download a fresh template.`,
      });
      continue;
    }

    seenStudents.set(normalizedStudentId, excelRow);
    matchedStudents += 1;
    totalRows += 1;

    for (const [column, activity] of columnActivity) {
      const raw = row[column];
      if (raw == null || displayCell(raw) === '') continue;

      const classified = classifyGradeInput(
        String(raw),
        effectiveMaxScore.get(activity.id) ?? activity.maxScore,
      );
      if (classified.status === 'invalid') {
        errors.push({ row: excelRow, message: `${activity.title}: ${classified.message}` });
        continue;
      }
      if (classified.status === 'empty') continue;

      const key = gradeCellKey(student.userId, activity.id);
      const saved = ctx.savedScores[key];
      if (saved != null && Number(saved) === classified.score) {
        unchanged += 1;
        continue;
      }
      if (changeKeys.has(key)) continue;
      changeKeys.add(key);
      changes.push({
        studentId: student.userId,
        activityId: activity.id,
        score: classified.score,
        assessmentType: activity.type,
      });
    }
  }

  return {
    changes,
    maxScoreChanges,
    unchanged,
    errors,
    unknownColumns,
    matchedStudents,
    totalRows,
    mappedActivities: columnActivity.size,
  };
}
