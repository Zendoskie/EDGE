import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc },
}));

import {
  applyGradebookImport,
  gradebookImportErrorMessage,
  undoGradebookImport,
} from '@/lib/gradebook-import';

describe('gradebookImportErrorMessage', () => {
  it('maps the stable RPC error tokens to instructor-facing copy', () => {
    expect(gradebookImportErrorMessage('student_not_enrolled')).toMatch(/no longer active/i);
    expect(gradebookImportErrorMessage('score_out_of_range')).toMatch(/outside the assessment range/i);
    expect(gradebookImportErrorMessage('max_score_below_saved_score')).toMatch(/lower than a score already saved/i);
    expect(gradebookImportErrorMessage('undo_out_of_order')).toMatch(/newest import/i);
    expect(gradebookImportErrorMessage('already_undone')).toMatch(/already undone/i);
  });

  it('falls back to the raw message, then generic copy', () => {
    expect(gradebookImportErrorMessage('custom failure')).toBe('custom failure');
    expect(gradebookImportErrorMessage(null)).toBe('The import failed. Try again.');
  });
});

describe('applyGradebookImport', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('sends grades and totals to one atomic RPC', async () => {
    rpc.mockResolvedValue({
      data: { batch_id: 'batch-1', grades: 1, max_scores: 1 },
      error: null,
    });

    const summary = await applyGradebookImport({
      subjectId: 'sub-1',
      fileName: 'PL101-grades.xlsx',
      changes: [
        { studentId: 's1', activityId: 'act-1', score: 80, assessmentType: 'activity' },
      ],
      maxScoreChanges: [{ activityId: 'act-1', title: 'Activity 1', from: 100, to: 120 }],
    });

    expect(summary).toEqual({ batchId: 'batch-1', grades: 1, maxScores: 1 });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('import_gradebook', {
      p_subject_id: 'sub-1',
      p_file_name: 'PL101-grades.xlsx',
      p_grades: [
        { student_id: 's1', activity_id: 'act-1', score: 80, assessment_type: 'activity' },
      ],
      p_max_scores: [{ activity_id: 'act-1', max_score: 120 }],
    });
  });

  it('throws the mapped message when the RPC rejects', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'student_not_enrolled' } });

    await expect(
      applyGradebookImport({
        subjectId: 'sub-1',
        fileName: 'file.xlsx',
        changes: [],
        maxScoreChanges: [],
      }),
    ).rejects.toThrow(/no longer active/i);
  });
});

describe('undoGradebookImport', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('returns the restored, removed, and skipped counts', async () => {
    rpc.mockResolvedValue({
      data: {
        restored: 2,
        removed: 1,
        skipped: 3,
        max_scores_restored: 1,
        max_scores_skipped: 0,
      },
      error: null,
    });

    await expect(undoGradebookImport('batch-1')).resolves.toEqual({
      restored: 2,
      removed: 1,
      skipped: 3,
      maxScoresRestored: 1,
      maxScoresSkipped: 0,
    });
    expect(rpc).toHaveBeenCalledWith('undo_grade_import', { p_batch_id: 'batch-1' });
  });

  it('throws the mapped message when undo is out of order', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'undo_out_of_order' } });

    await expect(undoGradebookImport('batch-1')).rejects.toThrow(/newest import/i);
  });
});
