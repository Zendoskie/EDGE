import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FileWarning, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import {
  listCorrectionsForReview,
  reviewRecordCorrection,
  type CorrectionReviewRow,
  type CorrectionStatus,
} from '@/lib/correction-review';
import { recalculateSubjectRisk } from '@/lib/recalculate-risk';

type Decision = Exclude<CorrectionStatus, 'pending'>;

const TYPE_LABEL: Record<string, string> = {
  grade: 'Grade',
  attendance: 'Attendance',
  score: 'Score',
  other: 'Other',
};

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  under_review: 'Under review',
  resolved: 'Resolved',
  rejected: 'Rejected',
};

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'resolved') return 'default';
  if (status === 'rejected') return 'destructive';
  if (status === 'under_review') return 'outline';
  return 'secondary';
}

function subjectLabel(row: CorrectionReviewRow): string {
  if (!row.subject?.code) return 'All / attendance';
  return row.subject.name ? `${row.subject.code} - ${row.subject.name}` : row.subject.code;
}

export function CorrectionReviewPanel() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<CorrectionReviewRow | null>(null);
  const [decision, setDecision] = useState<Decision>('resolved');
  const [notes, setNotes] = useState('');

  const {
    data: rows = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['record-corrections-review', user?.id],
    enabled: !!user?.id,
    queryFn: listCorrectionsForReview,
  });

  const reviewMutation = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error('No correction selected');
      await reviewRecordCorrection({
        correctionId: target.id,
        status: decision,
        reviewNotes: notes,
      });
    },
    onSuccess: () => {
      toast.success(
        decision === 'resolved'
          ? 'Correction approved and the linked record was updated.'
          : `Correction marked ${STATUS_LABEL[decision].toLowerCase()}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['record-corrections-review', user?.id] });
      // Best-effort: the subject owner may be allowed to refresh risk here. A
      // counselor cannot run predict-risk, so the RPC also notifies the owner.
      if (decision === 'resolved' && target?.subject_id) {
        void recalculateSubjectRisk(target.subject_id);
      }
      setTarget(null);
      setNotes('');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not update the correction request'),
  });

  const openReview = (row: CorrectionReviewRow, next: Decision) => {
    setTarget(row);
    setDecision(next);
    setNotes(row.review_notes ?? '');
  };

  const openCount = rows.filter(
    (r) => r.status === 'pending' || r.status === 'under_review',
  ).length;

  const needsLinkedTarget =
    !!target &&
    target.correction_type !== 'other' &&
    !target.target_submission_id &&
    !target.target_attendance_id;
  const resolveBlocked = decision === 'resolved' && needsLinkedTarget;

  return (
    <Card className="bg-card/90">
      <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2 pt-3 px-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileWarning className="h-4 w-4" />
          Record correction requests
          {openCount > 0 ? (
            <span className="text-sm font-normal text-muted-foreground">({openCount} open)</span>
          ) : null}
        </CardTitle>
      </CardHeader>

      <CardContent className="px-4 pb-4">
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading correction requests...
          </p>
        ) : error ? (
          <p className="text-sm text-destructive">
            Could not load correction requests: {(error as Error).message}
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No correction requests yet. Students can flag a grade, score, or attendance record they
            believe is wrong.
          </p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.id} className="rounded-lg border border-border/60 p-3 space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {subjectLabel(r)} · {TYPE_LABEL[r.correction_type] ?? r.correction_type}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      Student:{' '}
                      {r.student?.full_name ?? r.student?.email ?? r.student_id}
                      {r.student?.student_id ? ` (${r.student.student_id})` : ''}
                    </p>
                  </div>
                  <Badge variant={statusVariant(r.status)} className="shrink-0 self-start">
                    {STATUS_LABEL[r.status] ?? r.status}
                  </Badge>
                </div>

                <div className="grid gap-1 text-sm sm:grid-cols-2">
                  <p className="text-muted-foreground">
                    Record: <span className="text-foreground">{r.record_reference}</span>
                  </p>
                  <p className="text-muted-foreground">
                    Change: <span className="text-foreground">{r.current_value}</span>
                    {' → '}
                    <span className="font-medium text-foreground">{r.proposed_value}</span>
                  </p>
                </div>

                {r.evidence_notes ? (
                  <p className="text-xs text-muted-foreground">{r.evidence_notes}</p>
                ) : null}
                {r.review_notes ? (
                  <p className="text-xs text-muted-foreground">
                    Review note: <span className="text-foreground">{r.review_notes}</span>
                  </p>
                ) : null}
                {r.applied_at ? (
                  <p className="text-xs text-muted-foreground">
                    Applied to the linked record on {new Date(r.applied_at).toLocaleString()}.
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-muted-foreground">
                    {r.created_at ? new Date(r.created_at).toLocaleString() : ''}
                    {r.reviewed_at
                      ? ` · Reviewed ${new Date(r.reviewed_at).toLocaleString()}`
                      : ''}
                  </span>
                  <div className="ml-auto flex flex-wrap gap-2">
                    {r.status === 'pending' ? (
                      <Button size="sm" variant="outline" onClick={() => openReview(r, 'under_review')}>
                        Mark under review
                      </Button>
                    ) : null}
                    {r.status !== 'resolved' ? (
                      <Button size="sm" onClick={() => openReview(r, 'resolved')}>
                        Resolve
                      </Button>
                    ) : null}
                    {r.status !== 'rejected' && r.status !== 'resolved' ? (
                      <Button size="sm" variant="destructive" onClick={() => openReview(r, 'rejected')}>
                        Reject
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      >
        <DialogContent className="p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Review correction request</DialogTitle>
            <DialogDescription>
              {target ? `${subjectLabel(target)} - ${target.record_reference}` : ''}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <p className="text-sm">
              <span className="text-muted-foreground">Current:</span> {target?.current_value}
              {' → '}
              <span className="text-muted-foreground">Correct:</span>{' '}
              <span className="font-medium">{target?.proposed_value}</span>
            </p>
            {target?.target_submission_id || target?.target_attendance_id ? (
              <p className="text-xs text-muted-foreground">
                Linked to a specific {target?.target_attendance_id ? 'attendance' : 'assessment'}{' '}
                record. Approving writes the corrected value to that record.
              </p>
            ) : null}
            {resolveBlocked ? (
              <p className="text-sm text-destructive">
                This request is not linked to a specific record. It cannot be resolved without
                one; mark it rejected or ask the student to resubmit using the record picker.
              </p>
            ) : null}
            <div>
              <Label htmlFor="correction-review-notes">
                Review note ({STATUS_LABEL[decision].toLowerCase()})
              </Label>
              <Textarea
                id="correction-review-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Explain what you checked or what the student should do next."
                disabled={reviewMutation.isPending}
              />
            </div>
          </div>

          <DialogFooter className="gap-3 pt-4">
            <Button
              variant="outline"
              onClick={() => setTarget(null)}
              disabled={reviewMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => reviewMutation.mutate()}
              disabled={reviewMutation.isPending || resolveBlocked}
            >
              {reviewMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                `Mark ${STATUS_LABEL[decision].toLowerCase()}`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
