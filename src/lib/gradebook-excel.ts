import * as XLSX from 'xlsx';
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
const META_SHEET = 'EDGE-Meta';
const HEADER_ROW = 1;
const TYPE_ROW = 2;
const MAX_SCORE_ROW = 3;
const FIRST_DATA_ROW = 4;
const STUDENT_ID_COL = 0;
const STUDENT_NAME_COL = 1;
const FIRST_ACTIVITY_COL = 2;
export const MAX_IMPORT_ROWS = 1000;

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

  const metaRows: Array<Array<string | number>> = [
    ['Column Index', 'Activity ID', 'Title', 'Type', 'Max Score', 'Subject ID'],
    ...input.activities.map((activity, index) => [
      FIRST_ACTIVITY_COL + index,
      activity.id,
      activity.title,
      activity.type,
      activity.maxScore,
      input.subjectId,
    ]),
  ];
  const metaSheet = XLSX.utils.aoa_to_sheet(metaRows);
  metaSheet['!cols'] = [{ wch: 13 }, { wch: 38 }, { wch: 30 }, { wch: 16 }, { wch: 10 }, { wch: 38 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, GRADES_SHEET);
  XLSX.utils.book_append_sheet(workbook, metaSheet, META_SHEET);
  workbook.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };

  return workbook;
}

export function workbookToArrayBuffer(workbook: XLSX.WorkBook): ArrayBuffer {
  const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return data;
}

export function downloadGradebookTemplate(
  input: Parameters<typeof buildGradebookWorkbook>[0],
): string {
  const filename = gradebookTemplateFilename(input.subjectCode);
  const buffer = workbookToArrayBuffer(buildGradebookWorkbook(input));
  const blob = new Blob([buffer], {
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
  const workbook = XLSX.read(bytes, { type: 'array' });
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
