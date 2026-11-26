import * as XLSX from 'xlsx';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { gradeCellKey } from '@/lib/gradebook';
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_SHEETS,
  applyFrozenPane,
  buildGradebookWorkbook,
  gradebookTemplateFilename,
  parseGradebookWorkbook,
  type GradebookExcelActivity,
  type GradebookExcelStudent,
} from '@/lib/gradebook-excel';

const activities: GradebookExcelActivity[] = [
  { id: 'act-1', title: 'Quiz 1', type: 'quiz', maxScore: 50 },
  { id: 'act-2', title: 'Midterm Exam', type: 'midterm_exam', maxScore: 100 },
];

const students: GradebookExcelStudent[] = [
  { studentId: '22-1-70001', fullName: 'Alex Reyes', userId: 'user-1' },
  { studentId: '22-1-70002', fullName: 'Bianca Cruz', userId: 'user-2' },
];

const scores = {
  [gradeCellKey('user-1', 'act-1')]: 45,
  [gradeCellKey('user-1', 'act-2')]: 88,
  [gradeCellKey('user-2', 'act-1')]: 40,
};

const input = {
  subjectId: 'sub-1',
  subjectCode: 'BSCS-401',
  subjectName: 'Capstone Project 1',
  activities,
  students,
  scores,
};

function workbookBuffer(workbook: XLSX.WorkBook): ArrayBuffer {
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}

function parse(workbook: XLSX.WorkBook) {
  return parseGradebookWorkbook(workbookBuffer(workbook), {
    activities,
    students,
    savedScores: scores,
    subjectId: 'sub-1',
  });
}

function gradesSheet(workbook: XLSX.WorkBook): XLSX.WorkSheet {
  return workbook.Sheets.Grades;
}

describe('gradebook Excel template', () => {
  it('opens on the prefilled Gradebook sheet and keeps instructions plus hidden metadata', () => {
    const workbook = buildGradebookWorkbook(input);
    expect(workbook.SheetNames).toEqual(['Grades', 'Instructions', 'EDGE-Meta']);
    expect(workbook.Workbook?.Sheets?.[2]?.Hidden).toBe(1);
    expect((workbook.Workbook?.Views?.[0] as { activeTab?: number } | undefined)?.activeTab).toBe(0);

    const instructions = workbook.Sheets.Instructions;
    expect(instructions.A1?.v).toBe('EDGE gradebook import');
    expect(instructions.B2?.v).toBe('BSCS-401 — Capstone Project 1');

    const sheet = gradesSheet(workbook);
    expect(sheet.A1?.v).toBe('Student ID');
    expect(sheet.B1?.v).toBe('Student Name');
    expect(sheet.C1?.v).toBe('Quiz 1');
    expect(sheet.C2?.v).toBe('quiz');
    expect(sheet.C3?.v).toBe(50);
    expect(sheet.A4?.v).toBe('22-1-70001');
    expect(sheet.A4?.t).toBe('s');
    expect(sheet.A4?.z).toBe('@');
    expect(sheet.C4?.v).toBe(45);
    expect(sheet.D4?.v).toBe(88);
    expect(sheet.C5?.v).toBe(40);
    expect(sheet['!autofilter']?.ref).toBe('A1:D5');
  });

  it('freezes the header rows and columns in the downloaded workbook', () => {
    const workbook = buildGradebookWorkbook({ ...input, generatedAt: new Date('2026-11-12T00:00:00Z') });
    const buffer = workbookBuffer(workbook);
    const frozen = applyFrozenPane(buffer, 'Grades', 2, 3);
    const files = unzipSync(frozen);
    const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('xSplit="2"');
    expect(xml).toContain('ySplit="3"');
  });

  it('round-trips without reporting changes when scores are unchanged', () => {
    const result = parse(buildGradebookWorkbook(input));
    expect(result.changes).toEqual([]);
    expect(result.maxScoreChanges).toEqual([]);
    expect(result.unchanged).toBe(3);
    expect(result.matchedStudents).toBe(2);
    expect(result.mappedActivities).toBe(2);
    expect(result.errors).toEqual([]);
    expect(result.unknownColumns).toEqual([]);
  });

  it('reports a changed assessment max score', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C3 = { t: 'n', v: 100 };

    const result = parse(workbook);
    expect(result.maxScoreChanges).toEqual([
      { activityId: 'act-1', title: 'Quiz 1', from: 50, to: 100 },
    ]);
    expect(result.changes).toEqual([]);
    expect(result.unchanged).toBe(3);
    expect(result.errors).toEqual([]);
  });

  it('builds a sanitized filename', () => {
    expect(gradebookTemplateFilename('BSCS 401/A')).toBe(
      `EDGE-BSCS-401-A-grades-${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  });
});

describe('gradebook Excel import', () => {
  it('imports a changed score', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C4 = { t: 'n', v: 47 };

    const result = parse(workbook);
    expect(result.changes).toEqual([
      { studentId: 'user-1', activityId: 'act-1', score: 47, assessmentType: 'quiz' },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('treats blank cells as no change instead of clearing grades', () => {
    const workbook = buildGradebookWorkbook(input);
    delete gradesSheet(workbook).C4;

    const result = parse(workbook);
    expect(result.changes).toEqual([]);
    expect(result.unchanged).toBe(2);
  });

  it('skips and reports scores above the assessment maximum', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C4 = { t: 'n', v: 51 };

    const result = parse(workbook);
    expect(result.changes).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ row: 4 });
    expect(result.errors[0].message).toContain('cannot exceed 50');
  });

  it('accepts a score above the old max when the same file raises the max', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C3 = { t: 'n', v: 100 };
    gradesSheet(workbook).C4 = { t: 'n', v: 90 };

    const result = parse(workbook);
    expect(result.maxScoreChanges).toEqual([
      { activityId: 'act-1', title: 'Quiz 1', from: 50, to: 100 },
    ]);
    expect(result.changes).toEqual([
      { studentId: 'user-1', activityId: 'act-1', score: 90, assessmentType: 'quiz' },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('blocks lowering a max score below an existing score and skips that column', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C3 = { t: 'n', v: 40 };
    gradesSheet(workbook).C4 = { t: 'n', v: 38 };

    const result = parse(workbook);
    expect(result.maxScoreChanges).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('cannot lower the max score to 40');
    expect(result.changes).toEqual([]);
    expect(result.mappedActivities).toBe(1);
  });

  it('reports a non-numeric max score and skips that column', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C3 = { t: 's', v: 'n/a' };
    gradesSheet(workbook).C4 = { t: 'n', v: 47 };

    const result = parse(workbook);
    expect(result.maxScoreChanges).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('max score must be a number greater than 0');
    expect(result.changes).toEqual([]);
  });

  it('treats a blank max score cell as no change', () => {
    const workbook = buildGradebookWorkbook(input);
    delete gradesSheet(workbook).C3;

    const result = parse(workbook);
    expect(result.maxScoreChanges).toEqual([]);
    expect(result.unchanged).toBe(3);
    expect(result.errors).toEqual([]);
  });

  it('skips and reports non-numeric scores', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C4 = { t: 's', v: 'absent' };

    const result = parse(workbook);
    expect(result.changes).toEqual([]);
    expect(result.errors[0].message).toContain('Enter a numeric grade');
  });

  it('reports unknown columns without failing valid ones', () => {
    const workbook = buildGradebookWorkbook(input);
    XLSX.utils.sheet_add_aoa(gradesSheet(workbook), [['Bogus Column']], { origin: 'E1' });
    gradesSheet(workbook).C4 = { t: 'n', v: 47 };

    const result = parse(workbook);
    expect(result.unknownColumns).toEqual(['Bogus Column']);
    expect(result.changes).toHaveLength(1);
  });

  it('uses the metadata sheet when a header was renamed', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).C1 = { t: 's', v: 'Renamed Quiz' };
    gradesSheet(workbook).C4 = { t: 'n', v: 47 };

    const result = parse(workbook);
    expect(result.unknownColumns).toEqual([]);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0].activityId).toBe('act-1');
  });

  it('skips a row when the name does not match the student ID', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).B4 = { t: 's', v: 'Bianca Cruz' };
    gradesSheet(workbook).C4 = { t: 'n', v: 47 };

    const result = parse(workbook);
    expect(result.changes).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('belongs to Alex Reyes');
    expect(result.errors[0].message).toContain('Bianca Cruz');
    expect(result.matchedStudents).toBe(1);
  });

  it('matches names regardless of case and extra whitespace', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).B4 = { t: 's', v: '  alex   REYES ' };
    gradesSheet(workbook).C4 = { t: 'n', v: 47 };

    const result = parse(workbook);
    expect(result.errors).toEqual([]);
    expect(result.changes).toHaveLength(1);
  });

  it('reports unknown student IDs', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).A4 = { t: 's', v: '99-9-99999' };

    const result = parse(workbook);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ row: 4 });
    expect(result.errors[0].message).toContain('not an active student');
  });

  it('reports duplicate student rows', () => {
    const workbook = buildGradebookWorkbook(input);
    gradesSheet(workbook).A5 = { t: 's', v: '22-1-70001' };

    const result = parse(workbook);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('Duplicate student ID');
  });

  it('rejects files that were not created from the EDGE template', () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([['Name', 'Email'], ['Alex', 'alex@example.com']]),
      'Grades',
    );

    expect(() => parse(workbook)).toThrow(/not an EDGE grade template/i);
  });

  it('rejects a template downloaded for a different subject', () => {
    const workbook = buildGradebookWorkbook({ ...input, subjectId: 'sub-2' });

    expect(() => parse(workbook)).toThrow(/different subject/i);
  });

  it('rejects a file above the size limit', () => {
    const oversized = new Uint8Array(MAX_IMPORT_BYTES + 1);
    expect(() =>
      parseGradebookWorkbook(oversized, {
        activities,
        students,
        savedScores: scores,
        subjectId: 'sub-1',
      }),
    ).toThrow(/larger than 10 MB/i);
  });

  it('rejects a workbook with too many sheets', () => {
    const workbook = buildGradebookWorkbook(input);
    for (let index = 0; index < MAX_IMPORT_SHEETS; index++) {
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.aoa_to_sheet([[`Extra ${index}`]]),
        `Extra ${index}`,
      );
    }
    expect(workbook.SheetNames.length).toBeGreaterThan(MAX_IMPORT_SHEETS);
    expect(() => parse(workbook)).toThrow(/more than 10 sheets/i);
  });

  it('reports when the file exceeds the row limit', () => {
    const manyStudents: GradebookExcelStudent[] = Array.from({ length: 1001 }, (_, index) => ({
      studentId: `99-9-${String(index).padStart(5, '0')}`,
      fullName: `Student ${index}`,
      userId: `user-${index}`,
    }));
    const workbook = buildGradebookWorkbook({ ...input, students: manyStudents });

    const result = parseGradebookWorkbook(workbookBuffer(workbook), {
      activities,
      students: manyStudents,
      savedScores: {},
      subjectId: 'sub-1',
    });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('first 1000 student rows');
  });
});
