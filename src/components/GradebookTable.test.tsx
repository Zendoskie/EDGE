import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GradebookTable } from '@/components/GradebookTable';
import { gradeCellKey } from '@/lib/gradebook';
import { buildGradebookWorkbook, workbookToArrayBuffer } from '@/lib/gradebook-excel';

type ReferralBuilder = {
  eq: () => ReferralBuilder;
  order: () => ReferralBuilder;
  limit: () => ReferralBuilder;
  maybeSingle: () => Promise<{ data: unknown; error: null }>;
  then: (
    resolve: (value: unknown) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise<unknown>;
};

vi.mock('@/lib/recalculate-risk', () => ({
  recalculateSubjectRisk: async () => ({ ok: true, count: 0 }),
}));

const { upsert, rpc, invoke, fromCalls, updateCalls, state } = vi.hoisted(() => ({
  upsert: vi.fn(
    async (
      _rows: Array<Record<string, unknown>> | Record<string, unknown>,
      _options?: { onConflict?: string },
    ) => ({ error: null }),
  ),
  rpc: vi.fn(async (_name: string, _args?: Record<string, unknown>) => ({
    data: [] as unknown,
    error: null,
  })),
  invoke: vi.fn(async (_fn: string, _options?: { body?: unknown }) => ({
    data: { success: true },
    error: null,
  })),
  fromCalls: [] as string[],
  updateCalls: [] as Array<{ patch: Record<string, unknown>; id: string }>,
  state: {
    submissions: [] as Array<Record<string, unknown>>,
    releases: [] as Array<Record<string, unknown>>,
    importBatches: [] as Array<Record<string, unknown>>,
    enrollments: [
      { id: 'e1', student_id: 's1', subject_id: 'sub-1', status: 'active' },
      { id: 'e2', student_id: 's2', subject_id: 'sub-1', status: 'active' },
      { id: 'e3', student_id: 's3', subject_id: 'sub-1', status: 'pending' },
    ] as Array<Record<string, unknown>>,
    dropoutCases: [] as Array<Record<string, unknown>>,
  },
}));

const DEFAULT_SUBMISSIONS = [
  { id: 'grade-1', activity_id: 'quiz-1', student_id: 's1', score: 40, assessment_type: 'quiz' },
];

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      fromCalls.push(table);
      if (table === 'final_grade_releases') {
        return { select: () => ({ eq: async () => ({ data: state.releases, error: null }) }) };
      }
      if (table === 'enrollments') {
        return {
          select: () => ({
            // The gradebook loads the whole roster (active + inactive) for one query.
            eq: async () => ({ data: state.enrollments, error: null }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: async (_column: string, id: string) => {
              updateCalls.push({ patch, id });
              const enrollment = state.enrollments.find((row) => row.id === id);
              state.enrollments = state.enrollments.map((row) =>
                row.id === id ? { ...row, ...patch } : row,
              );
              if (patch.status === 'inactive' && enrollment && enrollment.status !== 'inactive') {
                const now = new Date().toISOString();
                const open = state.dropoutCases.find(
                  (row) =>
                    row.student_id === enrollment.student_id &&
                    row.subject_id === enrollment.subject_id &&
                    row.referral_type === 'dropout' &&
                    row.status === 'pending',
                );
                if (open) {
                  // Mirrors create_dropout_case(): reopen the one pending case for the new event.
                  open.enrollment_id = id;
                  open.created_at = now;
                  open.reinstatement_requested_at = null;
                  open.counselor_remarks = null;
                  open.reviewed_at = null;
                  open.reviewed_by = null;
                } else {
                  state.dropoutCases.push({
                    id: 'drop-1',
                    student_id: enrollment.student_id,
                    subject_id: enrollment.subject_id,
                    enrollment_id: id,
                    status: 'pending',
                    referral_type: 'dropout',
                    reinstatement_requested_at: null,
                    created_at: now,
                  });
                }
              }
              return { error: null };
            },
          }),
        };
      }
      if (table === 'counseling_referrals') {
        const builder: ReferralBuilder = {
          eq: () => builder,
          order: () => builder,
          limit: () => builder,
          maybeSingle: async () => ({ data: state.dropoutCases[0] ?? null, error: null }),
          then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
            Promise.resolve({ data: state.dropoutCases, error: null }).then(resolve, reject),
        };
        return { select: () => builder };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { user_id: 's1', full_name: 'Ana Cruz', student_id: '23-1', email: 'ana@example.com' },
                { user_id: 's2', full_name: 'Ben Diaz', student_id: '23-2', email: 'ben@example.com' },
                { user_id: 's3', full_name: 'Pending Student', student_id: '23-3', email: 'pending@example.com' },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'subjects') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { code: 'PL101', name: 'Programming Logic' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'grade_import_batches') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({ data: state.importBatches, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          in: async () => ({ data: state.submissions, error: null }),
        }),
        upsert,
      };
    },
    rpc,
    functions: { invoke },
  },
}));

const activities = [
  {
    id: 'act-1',
    title: 'Activity 1',
    type: 'activity',
    max_score: 100,
    subject_id: 'sub-1',
    created_at: '2026-01-01',
  },
  {
    id: 'quiz-1',
    title: 'Quiz 1',
    type: 'quiz',
    max_score: 50,
    subject_id: 'sub-1',
    created_at: '2026-01-02',
  },
];

type GradebookExtras = {
  gradingSystem?: { activity_weight: number; project_weight: number; attendance_weight: number; exam_weight: number } | null;
  attendance?: Array<{ student_id: string | null; status: string }>;
};

function renderGradebook(extras: GradebookExtras = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GradebookTable subjectId="sub-1" userId="instructor-1" activities={activities} {...extras} />
    </QueryClientProvider>,
  );
}

const ACTIVITY_ONLY = { activity_weight: 100, project_weight: 0, attendance_weight: 0, exam_weight: 0 };

function gradeWorkbookFile() {
  const workbook = buildGradebookWorkbook({
    subjectId: 'sub-1',
    subjectCode: 'PL101',
    subjectName: 'Programming Logic',
    activities: [
      { id: 'act-1', title: 'Activity 1', type: 'activity', maxScore: 100 },
      { id: 'quiz-1', title: 'Quiz 1', type: 'quiz', maxScore: 50 },
    ],
    students: [
      { studentId: '23-1', fullName: 'Ana Cruz', userId: 's1' },
      { studentId: '23-2', fullName: 'Ben Diaz', userId: 's2' },
    ],
    scores: {
      [gradeCellKey('s1', 'quiz-1')]: 40,
      [gradeCellKey('s2', 'act-1')]: 80,
    },
  });
  const buffer = workbookToArrayBuffer(workbook);
  const file = new File([buffer], 'PL101-grades.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  // jsdom's File does not implement arrayBuffer(), so provide it for the upload handler.
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  return file;
}

beforeEach(() => {
  state.submissions = [...DEFAULT_SUBMISSIONS];
  state.releases = [];
  state.importBatches = [];
  state.dropoutCases = [];
  state.enrollments = [
    { id: 'e1', student_id: 's1', subject_id: 'sub-1', status: 'active' },
    { id: 'e2', student_id: 's2', subject_id: 'sub-1', status: 'active' },
    { id: 'e3', student_id: 's3', subject_id: 'sub-1', status: 'pending' },
  ];
  fromCalls.length = 0;
  updateCalls.length = 0;
});

describe('GradebookTable', () => {
  it('shows assessments as columns and existing grades', async () => {
    renderGradebook();
    expect(await screen.findByText('Activity 1')).toBeTruthy();
    expect(screen.getByText('Quiz 1')).toBeTruthy();
    expect(screen.getByLabelText('Ana Cruz Activity 1')).toBeTruthy();
    expect(screen.getByLabelText('Ben Diaz Activity 1')).toBeTruthy();
    expect(screen.queryByText('Pending Student')).toBeNull();
    expect(screen.getByDisplayValue('40')).toBeTruthy();
    expect(screen.getAllByPlaceholderText('Missing').length).toBeGreaterThan(0);
  });

  it('does not write to the database when nothing changed', async () => {
    upsert.mockClear();
    rpc.mockClear();
    renderGradebook();
    fireEvent.click(await screen.findByRole('button', { name: /save grades/i }));
    await waitFor(() => expect(upsert).not.toHaveBeenCalled());
    expect(rpc).not.toHaveBeenCalled();
  });

  it('upserts only the edited grade for the matching student and assessment', async () => {
    upsert.mockClear();
    invoke.mockClear();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: [], error: null });
    renderGradebook();
    const activityInput = await screen.findByLabelText('Ben Diaz Activity 1');
    fireEvent.change(activityInput, { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /save grades/i }));
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    const [rows, options] = upsert.mock.calls[0];
    expect(rows).toEqual([
      expect.objectContaining({
        activity_id: 'act-1',
        student_id: 's2',
        score: 80,
        assessment_type: 'activity',
      }),
    ]);
    expect(options).toEqual({ onConflict: 'activity_id,student_id' });
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith(
      'send-notification',
      expect.objectContaining({
        body: expect.objectContaining({
          event: 'grades_posted',
          subject_id: 'sub-1',
          items: [{ activity_id: 'act-1', student_id: 's2' }],
        }),
      }),
    );
    expect(JSON.stringify(invoke.mock.calls)).not.toContain('ben@example.com');
    expect(JSON.stringify(invoke.mock.calls)).not.toContain('A grade is now available');
  });

  it('notifies only the still-ungraded student after a grade is published', async () => {
    upsert.mockClear();
    rpc.mockClear();
    invoke.mockClear();
    rpc.mockResolvedValueOnce({
      data: [
        {
          student_id: 's1',
          email: 'ana@example.com',
          notification_body: 'You have a missing grade for Activity 1 in PL101.',
          subject_code: 'PL101',
          subject_name: 'Programming Logic',
        },
      ],
      error: null,
    });
    renderGradebook();
    const activityInput = await screen.findByLabelText('Ben Diaz Activity 1');
    fireEvent.change(activityInput, { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /save grades/i }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('notify_missing_activity_grades', { p_activity_id: 'act-1' }),
    );
    expect(rpc).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      const missingCall = invoke.mock.calls.find(
        (call) => (call[1] as { body?: { event?: string } })?.body?.event === 'missing_grade',
      );
      expect(missingCall).toEqual([
        'send-notification',
        expect.objectContaining({
          body: expect.objectContaining({
            event: 'missing_grade',
            student_id: 's1',
            subject_id: 'sub-1',
            subject_code: 'PL101',
            body: 'You have a missing grade for Activity 1 in PL101.',
          }),
        }),
      ]);
    });
    const missingCalls = invoke.mock.calls.filter((call) =>
      String((call[1] as { body?: { body?: string } })?.body?.body ?? '').includes('missing grade'),
    );
    expect(missingCalls).toHaveLength(1);
  });

  it('blocks an invalid grade before saving', async () => {
    upsert.mockClear();
    renderGradebook();
    const activityInput = await screen.findByLabelText('Ana Cruz Activity 1');
    fireEvent.change(activityInput, { target: { value: '150' } });
    expect(screen.getByText(/cannot exceed 100/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /save grades/i }));
    expect(upsert).not.toHaveBeenCalled();
  });

  it('marks a dropped-out student inactive and requests counselor reinstatement', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'request_student_reinstatement') {
        state.dropoutCases = state.dropoutCases.map((row) => ({
          ...row,
          reinstatement_requested_at: '2026-11-27T09:00:00.000Z',
        }));
        return { data: 'drop-1', error: null };
      }
      return { data: [], error: null };
    });

    renderGradebook({ gradingSystem: ACTIVITY_ONLY, attendance: [] });
    fireEvent.click(await screen.findByLabelText('Mark Ana Cruz inactive'));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText(/Mark Ana Cruz as inactive\?/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: /^mark inactive$/i }));

    await waitFor(() => expect(updateCalls).toHaveLength(1));
    expect(updateCalls[0]).toEqual({ patch: { status: 'inactive' }, id: 'e1' });

    // The inactive student leaves the gradebook grid but stays visible for a reinstatement request.
    await waitFor(() => expect(screen.queryByLabelText('Ana Cruz Activity 1')).toBeNull());
    expect(await screen.findByText('Inactive students')).toBeTruthy();
    expect(screen.getByLabelText('Request reinstatement for Ana Cruz')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Request reinstatement for Ana Cruz'));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('request_student_reinstatement', { p_enrollment_id: 'e1' }),
    );
    expect(await screen.findByText('Pending counselor approval')).toBeTruthy();
    expect(screen.queryByLabelText('Ana Cruz Activity 1')).toBeNull();
    expect(updateCalls).toHaveLength(1);
  });

  it('reopens the one pending dropout case for a second inactive event without reusing the old request', async () => {
    state.dropoutCases = [
      {
        id: 'drop-old',
        student_id: 's1',
        subject_id: 'sub-1',
        enrollment_id: 'e1',
        status: 'pending',
        referral_type: 'dropout',
        reinstatement_requested_at: '2026-11-27T09:00:00.000Z',
        counselor_remarks: 'stale remark from previous cycle',
        created_at: '2026-11-27T08:00:00.000Z',
      },
    ];

    renderGradebook({ gradingSystem: ACTIVITY_ONLY, attendance: [] });
    fireEvent.click(await screen.findByLabelText('Mark Ana Cruz inactive'));
    const dialog = within(await screen.findByRole('alertdialog'));
    fireEvent.click(dialog.getByRole('button', { name: /^mark inactive$/i }));

    await waitFor(() => expect(updateCalls).toHaveLength(1));
    expect(await screen.findByText('Inactive students')).toBeTruthy();
    // Fresh case state: the stale request/remarks were cleared, so the instructor
    // is offered a new reinstatement request instead of the old pending approval.
    expect(await screen.findByLabelText('Request reinstatement for Ana Cruz')).toBeTruthy();
    expect(screen.queryByText('Pending counselor approval')).toBeNull();
    expect(state.dropoutCases).toHaveLength(1);
    expect(state.dropoutCases[0]).toMatchObject({
      id: 'drop-old',
      enrollment_id: 'e1',
      status: 'pending',
      reinstatement_requested_at: null,
      counselor_remarks: null,
    });
  });

  it('imports an Excel file through one atomic RPC instead of client writes', async () => {
    upsert.mockClear();
    rpc.mockReset();
    rpc.mockImplementation(async (name: string) => {
      if (name === 'import_gradebook') {
        return { data: { batch_id: 'batch-1', grades: 1, max_scores: 0 }, error: null };
      }
      return { data: [], error: null };
    });
    renderGradebook();
    await screen.findByLabelText('Ana Cruz Activity 1');

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [gradeWorkbookFile()] } });

    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('button', { name: /import 1 grade/i }));

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'import_gradebook',
        expect.objectContaining({
          p_subject_id: 'sub-1',
          p_file_name: 'PL101-grades.xlsx',
          p_grades: [
            {
              student_id: 's2',
              activity_id: 'act-1',
              score: 80,
              assessment_type: 'activity',
            },
          ],
          p_max_scores: [],
        }),
      ),
    );
    expect(upsert).not.toHaveBeenCalled();
  });

  it('undoes the newest import from the import history popover', async () => {
    state.importBatches = [
      {
        id: 'batch-9',
        subject_id: 'sub-1',
        imported_by: 'instructor-1',
        file_name: 'PL101-grades.xlsx',
        grades_count: 2,
        max_scores_count: 0,
        undone_at: null,
        created_at: '2026-11-10T08:00:00Z',
      },
    ];
    rpc.mockReset();
    rpc.mockImplementation(async (name: string) => {
      if (name === 'undo_grade_import') {
        return {
          data: {
            restored: 2,
            removed: 0,
            skipped: 0,
            max_scores_restored: 0,
            max_scores_skipped: 0,
          },
          error: null,
        };
      }
      return { data: [], error: null };
    });
    renderGradebook();

    const historyButton = await screen.findByRole('button', { name: /import history/i });
    await waitFor(() => expect((historyButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(historyButton);
    fireEvent.click(await screen.findByRole('button', { name: /^undo$/i }));

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('undo_grade_import', { p_batch_id: 'batch-9' }),
    );
  });
});

describe('GradebookTable required-grade indicator (Phase 3B completeness rules)', () => {
  it('counts missing rows as missing and a real zero as entered', async () => {
    state.submissions = [
      { id: 'g1', activity_id: 'quiz-1', student_id: 's1', score: 40, assessment_type: 'quiz' },
      { id: 'g2', activity_id: 'act-1', student_id: 's1', score: 0, assessment_type: 'activity' },
      { id: 'g3', activity_id: 'act-1', student_id: 's2', score: null, assessment_type: 'activity' },
    ];
    renderGradebook({ gradingSystem: ACTIVITY_ONLY, attendance: [] });
    expect((await screen.findAllByText('All required grades entered')).length).toBe(1);
    const ben = screen.getByRole('button', { name: 'Ben Diaz: 2 required grades missing' });
    fireEvent.click(ben);
    const popover = within(await screen.findByRole('dialog'));
    expect(popover.getByText('Activity 1 (Activity): no score')).toBeTruthy();
    expect(popover.getByText('Quiz 1 (Quiz): no score')).toBeTruthy();
  });

  it('applies configured weights and the exam split: zero-weight categories are not required', async () => {
    renderGradebook({
      gradingSystem: { activity_weight: 0, project_weight: 0, attendance_weight: 0, exam_weight: 100 },
      attendance: [],
    });
    const ana = await screen.findByRole('button', { name: 'Ana Cruz: 2 required grades missing' });
    fireEvent.click(ana);
    const popover = within(await screen.findByRole('dialog'));
    expect(popover.getByText('No Midterm Exam assessment yet')).toBeTruthy();
    expect(popover.getByText('No Final Exam assessment yet')).toBeTruthy();
    expect(screen.queryByText(/Activity 1 \(Activity\): no score/)).toBeNull();
  });

  it('requires attendance when it is weighted and ignores drafts until saved', async () => {
    renderGradebook({
      gradingSystem: { activity_weight: 50, project_weight: 0, attendance_weight: 50, exam_weight: 0 },
      attendance: [{ student_id: 's1', status: 'present' }, { student_id: 's2', status: 'excused' }],
    });
    expect(await screen.findByRole('button', { name: 'Ana Cruz: 1 required grade missing' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ben Diaz: 3 required grades missing' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ben Diaz Activity 1'), { target: { value: '80' } });
    expect(screen.getByRole('button', { name: 'Ben Diaz: 3 required grades missing' })).toBeTruthy();
    expect(screen.getByText(/Save grades first/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /release final grades/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows no indicator while weights or attendance are still loading', async () => {
    renderGradebook({ attendance: [] });
    expect(await screen.findByText('Activity 1')).toBeTruthy();
    expect(screen.queryByText('All required grades entered')).toBeNull();
    expect(screen.queryByRole('button', { name: /required grades? missing/ })).toBeNull();
  });

  it('reads release status with one subject-scoped query, not one per student', async () => {
    state.releases = [
      { student_id: 's1', status: 'released', final_grade: 88.5, released_at: '2026-10-01', review_reason: null },
      { student_id: 's2', status: 'needs_review', final_grade: null, released_at: '2026-10-01', review_reason: 'score_changed' },
    ];
    renderGradebook({ gradingSystem: ACTIVITY_ONLY, attendance: [] });
    expect(await screen.findByText('Final 88.50%')).toBeTruthy();
    expect(screen.getByText('Under review')).toBeTruthy();
    expect(screen.getByText('A score changed')).toBeTruthy();
    expect(fromCalls.filter((t) => t === 'final_grade_releases')).toHaveLength(1);
  });

  it('refreshes only the subject release query after grades are saved', async () => {
    renderGradebook({ gradingSystem: ACTIVITY_ONLY, attendance: [] });
    fireEvent.change(await screen.findByLabelText('Ben Diaz Activity 1'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /save grades/i }));
    await waitFor(() => expect(upsert).toHaveBeenCalled());
    await waitFor(() => expect(fromCalls.filter((t) => t === 'final_grade_releases')).toHaveLength(2));
  });
});
