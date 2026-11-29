import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  useCounselingReferrals,
  type CounselingReferralRow,
} from '@/hooks/useCounselingReferrals';
import { StudentEngagementActions } from '@/components/StudentEngagementActions';
import { CorrectionReviewPanel } from '@/components/CorrectionReviewPanel';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ReferralStatusBadge } from '@/components/ReferralStatusBadge';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { RiskBadge } from '@/components/RiskBadge';
import { formatFeedbackStatus, formatLastLogin } from '@/lib/engagement-format';
import { isDropoutReferral, isGuidanceRequestReferral, normalizeReferralStatus } from '@/lib/referral-utils';
import { KpiCard } from '@/components/shell/KpiCard';
import { PageHeader } from '@/components/shell/PageHeader';
import { sendReferralNotification } from '@/lib/referral-notifications';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

type ReviewDecision = 'approved' | 'rejected';
type DropoutState = {
  label: string;
  variant: 'default' | 'secondary' | 'destructive' | 'outline';
};

function dropoutState(referral: CounselingReferralRow): DropoutState {
  const status = normalizeReferralStatus(referral.status);
  if (status === 'approved') {
    return { label: 'Reinstatement approved', variant: 'default' };
  }
  if (status === 'rejected') {
    return referral.reinstatement_requested_at
      ? { label: 'Reinstatement not approved', variant: 'destructive' }
      : { label: 'Case closed', variant: 'destructive' };
  }
  return referral.reinstatement_requested_at
    ? { label: 'Reinstatement requested', variant: 'secondary' }
    : { label: 'Awaiting guidance meeting', variant: 'outline' };
}

function subjectLabel(referral: CounselingReferralRow): string {
  return referral.subject?.code
    ? `${referral.subject.code}${referral.subject.name ? ` — ${referral.subject.name}` : ''}`
    : referral.subject_id;
}

export default function GuidanceReferrals() {
  const { user, role } = useAuth();
  const queryClient = useQueryClient();
  const [view, setView] = useState<'interventions' | 'dropouts'>('interventions');
  const [reviewTarget, setReviewTarget] = useState<CounselingReferralRow | null>(null);
  const [reviewDecision, setReviewDecision] = useState<ReviewDecision>('approved');
  const [counselorRemarks, setCounselorRemarks] = useState('');
  const [meetingConfirmed, setMeetingConfirmed] = useState(false);
  const [meetingTarget, setMeetingTarget] = useState<CounselingReferralRow | null>(null);
  const [meetingRemarks, setMeetingRemarks] = useState('');
  const [interventionTarget, setInterventionTarget] =
    useState<CounselingReferralRow | null>(null);

  const {
    data: referrals = [],
    isLoading,
    error: referralsError,
  } = useCounselingReferrals();

  const reviewMutation = useMutation({
    mutationFn: async ({
      referral,
      status,
      remarks,
    }: {
      referral: CounselingReferralRow;
      status: ReviewDecision;
      remarks: string | null;
    }) => {
      const dropout = isDropoutReferral(referral);
      if (dropout && status === 'approved' && !referral.reinstatement_requested_at) {
        throw new Error('The instructor must request reinstatement before you can approve it.');
      }

      const { error } = await supabase
        .from('counseling_referrals')
        .update({
          status,
          reviewed_at: new Date().toISOString(),
          reviewed_by: user!.id,
          counselor_remarks: remarks,
        })
        .eq('id', referral.id);
      if (error) throw error;

      const email = await sendReferralNotification({
        event: 'referral_decided',
        referralId: referral.id,
        counselorRemarks: remarks,
      });
      return { emailError: email.emailError, status, dropout, requested: Boolean(referral.reinstatement_requested_at) };
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['guidance-referrals', user?.id] });
      void queryClient.invalidateQueries({ queryKey: ['student-counseling-referrals'] });
      void queryClient.invalidateQueries({ queryKey: ['instructor-counseling-referrals'] });
      void queryClient.invalidateQueries({ queryKey: ['counseling-referrals'] });
      void queryClient.invalidateQueries({ queryKey: ['dropout-cases'] });
      void queryClient.invalidateQueries({ queryKey: ['enrollments'] });

      if (result.dropout) {
        if (result.status === 'approved') {
          toast.success('Reinstatement approved. The student is active again.');
        } else if (result.requested) {
          toast.success('Reinstatement not approved. The student stays inactive.');
        } else {
          toast.success('Dropout case closed. The student stays inactive.');
        }
      } else {
        toast.success(result.status === 'approved' ? 'Intervention approved' : 'Intervention rejected');
      }

      if (result.emailError) toast.message(result.emailError);
      setReviewTarget(null);
      setCounselorRemarks('');
      setMeetingConfirmed(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const meetingMutation = useMutation({
    mutationFn: async ({
      referral,
      remarks,
    }: {
      referral: CounselingReferralRow;
      remarks: string | null;
    }) => {
      const email = await sendReferralNotification({
        event: 'dropout_meeting',
        referralId: referral.id,
        counselorRemarks: remarks,
      });
      return email;
    },
    onSuccess: (email) => {
      if (email.emailError) {
        toast.message(email.emailError);
        return;
      }
      toast.success('Meeting email sent to the student.');
      setMeetingTarget(null);
      setMeetingRemarks('');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const interventions = useMemo(
    () => referrals.filter((referral) => !isDropoutReferral(referral)),
    [referrals],
  );
  const dropouts = useMemo(
    () => referrals.filter((referral) => isDropoutReferral(referral)),
    [referrals],
  );

  const pendingCount = useMemo(
    () => interventions.filter((r) => normalizeReferralStatus(r.status) === 'pending').length,
    [interventions],
  );

  const approvedCount = useMemo(
    () => interventions.filter((r) => normalizeReferralStatus(r.status) === 'approved').length,
    [interventions],
  );

  const rejectedCount = useMemo(
    () => interventions.filter((r) => normalizeReferralStatus(r.status) === 'rejected').length,
    [interventions],
  );

  const openDropoutCount = useMemo(
    () => dropouts.filter((r) => normalizeReferralStatus(r.status) === 'pending').length,
    [dropouts],
  );

  const [filterTab, setFilterTab] = useState<'all' | 'pending' | 'reviewed'>('pending');

  const filteredReferrals = useMemo(() => {
    if (filterTab === 'pending') {
      return interventions.filter((r) => normalizeReferralStatus(r.status) === 'pending');
    }
    if (filterTab === 'reviewed') {
      return interventions.filter((r) => {
        const s = normalizeReferralStatus(r.status);
        return s === 'approved' || s === 'rejected';
      });
    }
    return interventions;
  }, [interventions, filterTab]);

  const dropoutGroups = useMemo(() => {
    const groups = new Map<
      string,
      { studentId: string; student: CounselingReferralRow['student']; rows: CounselingReferralRow[] }
    >();
    for (const referral of dropouts) {
      const existing = groups.get(referral.student_id);
      if (existing) {
        existing.rows.push(referral);
      } else {
        groups.set(referral.student_id, {
          studentId: referral.student_id,
          student: referral.student,
          rows: [referral],
        });
      }
    }
    return [...groups.values()]
      .map((group) => ({
        ...group,
        rows: [...group.rows].sort((a, b) => {
          const rank = (row: CounselingReferralRow) =>
            normalizeReferralStatus(row.status) === 'pending' ? 0 : 1;
          return rank(a) - rank(b) || (b.created_at ?? '').localeCompare(a.created_at ?? '');
        }),
      }))
      .sort((a, b) =>
        (a.student?.full_name ?? a.student?.email ?? '').localeCompare(
          b.student?.full_name ?? b.student?.email ?? '',
          undefined,
          { sensitivity: 'base' },
        ),
      );
  }, [dropouts]);

  const openReview = (referral: CounselingReferralRow, status: ReviewDecision) => {
    setReviewTarget(referral);
    setReviewDecision(status);
    setCounselorRemarks('');
    setMeetingConfirmed(false);
  };

  const openMeeting = (referral: CounselingReferralRow) => {
    setMeetingTarget(referral);
    setMeetingRemarks('');
  };

  const confirmReview = () => {
    if (!reviewTarget) return;
    reviewMutation.mutate({
      referral: reviewTarget,
      status: reviewDecision,
      remarks: counselorRemarks.trim() || null,
    });
  };

  const confirmMeeting = () => {
    if (!meetingTarget) return;
    meetingMutation.mutate({
      referral: meetingTarget,
      remarks: meetingRemarks.trim() || null,
    });
  };

  if (role !== 'guidance_counselor') {
    return <Navigate to="/dashboard" replace />;
  }

  const renderReferral = (r: CounselingReferralRow) => {
    const isGuidance = isGuidanceRequestReferral(r);
    return (
    <div key={r.id} className="rounded-lg border border-border/60 p-3 space-y-2 min-w-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <p className="font-medium text-sm">
            {r.subject?.code ?? r.subject_id} — {r.subject?.name ?? 'Subject name unavailable'}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            Student: {r.student?.full_name ?? r.student?.email ?? r.student_id} ({r.student?.student_id ?? 'Student no. unavailable'})
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {isGuidance
              ? 'Requested by: Student (self-requested guidance)'
              : `Referred by: ${r.instructor?.full_name ?? r.instructor?.email ?? '—'}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
          {isGuidance ? <Badge variant="secondary">Guidance request</Badge> : null}
          {r.prediction?.risk_level ? <RiskBadge level={r.prediction.risk_level} evidence={r.prediction} /> : null}
          <ReferralStatusBadge status={r.status} />
        </div>
      </div>

      {r.prediction?.risk_score != null ? (
        <p className="text-xs text-muted-foreground">
          Risk score: <span className="font-medium text-foreground">{Number(r.prediction.risk_score).toFixed(2)}/100</span>
        </p>
      ) : null}

      {r.recommendation_message ? (
        <div>
          <p className="text-xs font-medium text-foreground">Instructor remarks</p>
          <p className="text-sm text-muted-foreground line-clamp-2">{r.recommendation_message}</p>
        </div>
      ) : null}

      {r.latest_engagement_feedback ? (
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-2 space-y-1">
          <p className="text-xs font-medium text-foreground">Student feedback</p>
          <p className="text-sm text-muted-foreground line-clamp-2">{r.latest_engagement_feedback.message}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{formatFeedbackStatus(r.latest_engagement_feedback.status)}</Badge>
            <span>{formatLastLogin(r.latest_engagement_feedback.created_at)}</span>
          </div>
        </div>
      ) : null}

      {r.latest_feedback ? (
        <div className="rounded-lg border border-border/50 bg-muted/30 p-2 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium text-foreground">Risk-related feedback</p>
            {r.latest_feedback.risk_level ? <RiskBadge level={r.latest_feedback.risk_level} /> : null}
          </div>
          {r.latest_feedback.details ? (
            <p className="text-sm text-muted-foreground line-clamp-2">{r.latest_feedback.details}</p>
          ) : null}
        </div>
      ) : null}

      {r.counselor_remarks ? (
        <p className="text-xs text-muted-foreground line-clamp-2">{r.counselor_remarks}</p>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Requested: {r.created_at ? new Date(r.created_at).toLocaleString() : '—'}
        {r.reviewed_at ? ` · Reviewed ${new Date(r.reviewed_at).toLocaleString()}` : ''}
      </p>

      {normalizeReferralStatus(r.status) === 'pending' ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" onClick={() => openReview(r, 'approved')} disabled={reviewMutation.isPending}>
            Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => openReview(r, 'rejected')} disabled={reviewMutation.isPending}>
            Reject
          </Button>
        </div>
      ) : normalizeReferralStatus(r.status) === 'approved' ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" variant="outline" onClick={() => setInterventionTarget(r)}>
            Track intervention outcome
          </Button>
        </div>
      ) : null}
    </div>
    );
  };

  const renderDropout = (r: CounselingReferralRow) => {
    const state = dropoutState(r);
    const status = normalizeReferralStatus(r.status);
    const requested = Boolean(r.reinstatement_requested_at);

    return (
      <div key={r.id} className="rounded-lg border border-border/60 p-3 space-y-2 min-w-0">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0">
            <p className="font-medium text-sm">{subjectLabel(r)}</p>
            <p className="text-xs text-muted-foreground truncate">
              Instructor: {r.instructor?.full_name ?? r.instructor?.email ?? '—'}
            </p>
            <p className="text-xs text-muted-foreground">
              Dropped: {r.created_at ? new Date(r.created_at).toLocaleString() : '—'}
              {requested && r.reinstatement_requested_at
                ? ` · Reinstatement requested ${new Date(r.reinstatement_requested_at).toLocaleString()}`
                : ''}
            </p>
          </div>
          <Badge variant={state.variant} className="shrink-0 self-start">{state.label}</Badge>
        </div>

        {r.recommendation_message ? (
          <p className="text-sm text-muted-foreground line-clamp-2">{r.recommendation_message}</p>
        ) : null}

        {r.counselor_remarks ? (
          <div>
            <p className="text-xs font-medium text-foreground">Counselor remarks</p>
            <p className="text-sm text-muted-foreground line-clamp-2">{r.counselor_remarks}</p>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" variant="outline" onClick={() => openMeeting(r)} disabled={meetingMutation.isPending}>
            {status === 'pending' ? 'Email student for meeting' : 'Email student'}
          </Button>
          {status === 'pending' && requested ? (
            <>
              <Button size="sm" onClick={() => openReview(r, 'approved')} disabled={reviewMutation.isPending}>
                Approve reinstatement
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openReview(r, 'rejected')}
                disabled={reviewMutation.isPending}
              >
                Reject reinstatement
              </Button>
            </>
          ) : null}
          {status === 'pending' && !requested ? (
            <Button
              size="sm"
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => openReview(r, 'rejected')}
              disabled={reviewMutation.isPending}
            >
              Close case (student not returning)
            </Button>
          ) : null}
        </div>
      </div>
    );
  };

  const isDropoutTarget = isDropoutReferral(reviewTarget);
  const isApproval = reviewDecision === 'approved';
  const reviewTitle = isDropoutTarget
    ? isApproval
      ? 'Approve reinstatement'
      : reviewTarget?.reinstatement_requested_at
        ? 'Reject reinstatement'
        : 'Close dropout case'
    : isApproval
      ? 'Approve intervention'
      : 'Reject intervention';

  const reviewDescription = isDropoutTarget
    ? isApproval
      ? 'Confirm the face-to-face guidance meeting, then approve the student to return. The enrollment becomes active immediately.'
      : reviewTarget?.reinstatement_requested_at
        ? 'The student stays inactive. Add optional remarks for the student and instructor.'
        : 'Close this dropout case because the student is not returning. The student stays inactive.'
    : 'Add optional remarks for the student and instructor. They will be notified automatically by email.';

  return (
    <div className="space-y-4 animate-fade-in min-w-0">
      <PageHeader title="Counselor Dashboard" description="Review academic interventions and dropout reinstatement cases" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard label="Open interventions" value={pendingCount} accent />
        <KpiCard label="Open dropout cases" value={openDropoutCount} />
        <KpiCard label="Approved interventions" value={approvedCount} />
        <KpiCard label="Rejected interventions" value={rejectedCount} />
      </div>

      <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
        <TabsList className="grid w-full max-w-lg grid-cols-2 h-auto sm:h-9">
          <TabsTrigger value="interventions" className="text-xs sm:text-sm">
            Academic interventions
          </TabsTrigger>
          <TabsTrigger value="dropouts" className="text-xs sm:text-sm">
            Dropouts{openDropoutCount > 0 ? ` (${openDropoutCount})` : ''}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {view === 'interventions' ? (
        <div className="space-y-3">
          <CorrectionReviewPanel />
          <Card className="bg-card/90 w-full min-w-0">
          <CardHeader className="pb-2 pt-4 px-4 space-y-3">
            <CardTitle className="text-base">Interventions</CardTitle>
            <Tabs value={filterTab} onValueChange={(v) => setFilterTab(v as typeof filterTab)}>
              <TabsList className="grid w-full grid-cols-3 h-auto sm:h-9">
                <TabsTrigger value="pending" className="text-xs sm:text-sm">Pending ({pendingCount})</TabsTrigger>
                <TabsTrigger value="reviewed" className="text-xs sm:text-sm">Reviewed</TabsTrigger>
                <TabsTrigger value="all" className="text-xs sm:text-sm">All ({interventions.length})</TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>
          <CardContent className="min-w-0 px-4 pb-4">
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading interventions…</p>
            ) : referralsError ? (
              <p className="text-sm text-destructive">
                Could not load interventions. {referralsError instanceof Error ? referralsError.message : 'Please try again.'}
              </p>
            ) : filteredReferrals.length === 0 ? (
              <p className="text-sm text-muted-foreground">No interventions in this view.</p>
            ) : (
              <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                {filteredReferrals.map(renderReferral)}
              </div>
            )}
          </CardContent>
        </Card>
        </div>
      ) : (
        <Card className="bg-card/90 w-full min-w-0">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-base">Dropout cases</CardTitle>
            <p className="text-sm text-muted-foreground">
              Students marked inactive by an instructor. The student must meet the guidance counselor before a
              reinstatement request can be approved.
            </p>
          </CardHeader>
          <CardContent className="min-w-0 px-4 pb-4">
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading dropout cases…</p>
            ) : referralsError ? (
              <p className="text-sm text-destructive">
                Could not load dropout cases. {referralsError instanceof Error ? referralsError.message : 'Please try again.'}
              </p>
            ) : dropoutGroups.length === 0 ? (
              <p className="text-sm text-muted-foreground">No dropout cases yet.</p>
            ) : (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                {dropoutGroups.map((group) => (
                  <div key={group.studentId} className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2">
                    <div>
                      <p className="font-semibold text-sm">
                        {group.student?.full_name ?? group.student?.email ?? group.studentId}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {group.student?.student_id ? `${group.student.student_id} · ` : ''}
                        {group.student?.email ?? 'Email unavailable'}
                      </p>
                    </div>
                    <div className="space-y-2">{group.rows.map(renderDropout)}</div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={!!reviewTarget} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{reviewTitle}</DialogTitle>
            <DialogDescription>{reviewDescription}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {isDropoutTarget && isApproval ? (
              <label className="flex items-start gap-2 rounded-md border border-border/60 p-3 text-sm">
                <Checkbox
                  checked={meetingConfirmed}
                  onCheckedChange={(checked) => setMeetingConfirmed(checked === true)}
                  aria-label="Confirm face-to-face guidance meeting"
                />
                <span>I confirm the student attended a face-to-face guidance meeting.</span>
              </label>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="counselor-remarks">Counselor remarks (optional)</Label>
              <Textarea
                id="counselor-remarks"
                value={counselorRemarks}
                onChange={(e) => setCounselorRemarks(e.target.value)}
                placeholder="Notes or next steps for the student and instructor"
                className="min-h-[100px]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewTarget(null)} disabled={reviewMutation.isPending}>
              Cancel
            </Button>
            <Button
              onClick={confirmReview}
              disabled={reviewMutation.isPending || (isDropoutTarget && isApproval && !meetingConfirmed)}
            >
              {reviewMutation.isPending ? 'Saving…' : isApproval ? 'Approve' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!meetingTarget} onOpenChange={(open) => !open && setMeetingTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Email student for a guidance meeting</DialogTitle>
            <DialogDescription>
              Send {meetingTarget?.student?.full_name ?? meetingTarget?.student?.email ?? 'the student'} a request to
              visit the guidance office about {meetingTarget ? subjectLabel(meetingTarget) : 'the subject'}. Add the
              schedule and any instructions.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="meeting-remarks">Meeting details (optional)</Label>
            <Textarea
              id="meeting-remarks"
              value={meetingRemarks}
              onChange={(e) => setMeetingRemarks(e.target.value)}
              placeholder="Example: Please visit the guidance office on Tuesday at 10:00 AM."
              className="min-h-[100px]"
            />
            {meetingTarget?.student?.email ? (
              <p className="text-xs text-muted-foreground">Email will be sent to {meetingTarget.student.email}.</p>
            ) : (
              <p className="text-xs text-destructive">This student has no email address on file.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMeetingTarget(null)} disabled={meetingMutation.isPending}>
              Cancel
            </Button>
            <Button onClick={confirmMeeting} disabled={meetingMutation.isPending || !meetingTarget?.student?.email}>
              {meetingMutation.isPending ? 'Sending…' : 'Send meeting email'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!interventionTarget}
        onOpenChange={(open) => {
          if (!open) setInterventionTarget(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Closed-loop counseling intervention</DialogTitle>
            <DialogDescription>
              Record the counseling action, schedule the follow-up, and later compare the
              student&apos;s engagement and risk outcomes.
            </DialogDescription>
          </DialogHeader>
          {interventionTarget ? (
            <StudentEngagementActions
              studentId={interventionTarget.student_id}
              studentEmail={interventionTarget.student?.email}
              subjectId={interventionTarget.subject_id}
              referralId={interventionTarget.id}
              variant="guidance"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
