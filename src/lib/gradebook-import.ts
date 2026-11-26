import { supabase } from '@/integrations/supabase/client';
import type { GradeChange } from '@/lib/gradebook';
import type { GradebookMaxScoreChange } from '@/lib/gradebook-excel';

export type GradebookImportBatch = {
  id: string;
  subjectId: string;
  importedBy: string | null;
  importedByName: string | null;
  fileName: string | null;
  gradesCount: number;
  maxScoresCount: number;
  undoneAt: string | null;
  createdAt: string;
};

export type GradebookImportSummary = {
  batchId: string | null;
  grades: number;
  maxScores: number;
};

export type GradebookUndoSummary = {
  restored: number;
  removed: number;
  skipped: number;
  maxScoresRestored: number;
  maxScoresSkipped: number;
};

type BatchRow = {
  id: string;
  subject_id: string;
  imported_by: string | null;
  file_name: string | null;
  grades_count: number;
  max_scores_count: number;
  undone_at: string | null;
  created_at: string;
};

function numberFrom(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function summaryFrom(data: unknown): GradebookImportSummary {
  const record = (data ?? {}) as Record<string, unknown>;
  return {
    batchId: typeof record.batch_id === 'string' ? record.batch_id : null,
    grades: numberFrom(record.grades),
    maxScores: numberFrom(record.max_scores),
  };
}

function undoSummaryFrom(data: unknown): GradebookUndoSummary {
  const record = (data ?? {}) as Record<string, unknown>;
  return {
    restored: numberFrom(record.restored),
    removed: numberFrom(record.removed),
    skipped: numberFrom(record.skipped),
    maxScoresRestored: numberFrom(record.max_scores_restored),
    maxScoresSkipped: numberFrom(record.max_scores_skipped),
  };
}

/** Maps the RPC's stable error tokens to instructor-facing copy. */
export function gradebookImportErrorMessage(raw: string | null | undefined): string {
  const message = (raw ?? '').toLowerCase();
  if (message.includes('not_authenticated')) return 'Your session expired. Sign in again and retry the import.';
  if (message.includes('subject_not_owned') || message.includes('forbidden')) {
    return 'You do not have permission to import grades for this subject.';
  }
  if (message.includes('no_changes')) return 'There are no grade or total-score changes to import.';
  if (message.includes('assessment_not_in_subject')) {
    return 'An assessment in this file is no longer part of this subject. Download a fresh template and try again.';
  }
  if (message.includes('student_not_enrolled')) {
    return 'A student in this file is no longer active in this subject. Download a fresh template and try again.';
  }
  if (message.includes('score_out_of_range')) {
    return 'A score in this file is outside the assessment range. Fix the highlighted cells and try again.';
  }
  if (message.includes('invalid_assessment_type')) {
    return 'An assessment type in this file is not supported. Download a fresh template and try again.';
  }
  if (message.includes('invalid_max_score')) return 'An assessment total must be a number greater than 0.';
  if (message.includes('max_score_below_saved_score')) {
    return 'A new assessment total is lower than a score already saved for that assessment.';
  }
  if (message.includes('batch_not_found')) return 'That import could not be found. Refresh and try again.';
  if (message.includes('already_undone')) return 'That import was already undone.';
  if (message.includes('undo_out_of_order')) {
    return 'Undo the newest import for this subject first, then retry.';
  }
  return raw?.trim() || 'The import failed. Try again.';
}

export async function applyGradebookImport(input: {
  subjectId: string;
  fileName: string;
  changes: GradeChange[];
  maxScoreChanges: GradebookMaxScoreChange[];
}): Promise<GradebookImportSummary> {
  const { data, error } = await supabase.rpc('import_gradebook', {
    p_subject_id: input.subjectId,
    p_file_name: input.fileName,
    p_grades: input.changes.map((change) => ({
      student_id: change.studentId,
      activity_id: change.activityId,
      score: change.score,
      assessment_type: change.assessmentType,
    })),
    p_max_scores: input.maxScoreChanges.map((change) => ({
      activity_id: change.activityId,
      max_score: change.to,
    })),
  });
  if (error) throw new Error(gradebookImportErrorMessage(error.message));
  return summaryFrom(data);
}

export async function listGradebookImports(subjectId: string, limit = 5): Promise<GradebookImportBatch[]> {
  const { data, error } = await supabase
    .from('grade_import_batches')
    .select('id, subject_id, imported_by, file_name, grades_count, max_scores_count, undone_at, created_at')
    .eq('subject_id', subjectId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;

  const rows = (data ?? []) as BatchRow[];
  const importerIds = [...new Set(rows.map((row) => row.imported_by).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (importerIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('user_id, full_name')
      .in('user_id', importerIds);
    for (const profile of profiles ?? []) {
      if (profile.user_id) names.set(profile.user_id, profile.full_name || '');
    }
  }

  return rows.map((row) => ({
    id: row.id,
    subjectId: row.subject_id,
    importedBy: row.imported_by,
    importedByName: row.imported_by ? names.get(row.imported_by) ?? null : null,
    fileName: row.file_name,
    gradesCount: row.grades_count,
    maxScoresCount: row.max_scores_count,
    undoneAt: row.undone_at,
    createdAt: row.created_at,
  }));
}

export async function undoGradebookImport(batchId: string): Promise<GradebookUndoSummary> {
  const { data, error } = await supabase.rpc('undo_grade_import', { p_batch_id: batchId });
  if (error) throw new Error(gradebookImportErrorMessage(error.message));
  return undoSummaryFrom(data);
}
