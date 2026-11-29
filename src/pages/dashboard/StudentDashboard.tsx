import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BookOpen, CalendarCheck, BarChart3, Brain, Bell, ChevronDown } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { RiskBadge } from '@/components/RiskBadge';
import { riskDisplayStatus } from '@/lib/risk-scoring';
import { gradeItemPercent, GRADING_PERCENT_HELP, type SubjectGradingWeights } from '@/lib/weighted-grading';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useCounselingReferrals } from '@/hooks/useCounselingReferrals';
import { CounselingReferralsCard } from '@/components/CounselingReferralsCard';
import { StudentEngagementCard } from '@/components/StudentEngagementCard';
import { GuidanceRequestButton } from '@/components/GuidanceRequestButton';
import { MyCorrectionsList } from '@/components/MyCorrectionsList';
import { ParentNotificationSettings } from '@/components/ParentNotificationSettings';
import { formatAssessmentTypeLabel } from '@/lib/assessment-types';
import { useTrackPageView } from '@/hooks/useActivityTracker';
import { useStudentEnrolledSubjectIds } from '@/hooks/useStudentEnrolledSubjectIds';
import { useStudentAcademicSnapshot } from '@/hooks/useStudentAcademicSnapshot';
import { KpiCard } from '@/components/shell/KpiCard';
import { PageHeader } from '@/components/shell/PageHeader';
import { submitRiskFeedback } from '@/lib/student-feedback-notification';
import { useStudentLearningRecommendationsSync } from '@/hooks/useStudentLearningRecommendationsSync';

interface RecentActivity {
  score: number | null;
  graded_at: string | null;
  activity_id: string;
  assessment_type: string | null;
  activities: {
    id: string;
    title: string;
    type: string;
    max_score: number;
    subjects: {
      code: string;
    };
  };
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  useStudentLearningRecommendationsSync(user?.id);
  useTrackPageView('view_subject_page', null, 'Student dashboard');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [selectedReasons, setSelectedReasons] = useState<Record<string, boolean>>({});
  const [details, setDetails] = useState("");
  const [feedbackSubjectId, setFeedbackSubjectId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState('activity');
  const { data: counselingReferrals = [], isLoading: referralsLoading } = useCounselingReferrals({
    enabled: activeTab === 'support',
  });
  const { data: enrolledSubjectIds = [], isFetched: enrollmentsFetched } = useStudentEnrolledSubjectIds(user?.id);
  const enrollmentsReady = !!user?.id && enrollmentsFetched;

  const { data: studentProgram } = useQuery({
    queryKey: ['student-program', user?.id],
    queryFn: async () => {
      if (!user?.id) return null;
      const { data, error } = await supabase
        .from('student_programs')
        .select('program_id, year_level, is_irregular, programs(code, name)')
        .eq('student_id', user.id)
        .maybeSingle();
      if (error) throw error;
      return data as {
        program_id: string | null;
        year_level: number | null;
        is_irregular: boolean | null;
        programs?: { code?: string | null; name?: string | null } | null;
      } | null;
    },
    enabled: !!user?.id,
  });

  const programCode = studentProgram?.programs?.code ?? undefined;
  const yearSectionLabel = studentProgram?.is_irregular
    ? 'Irregular Student'
    : studentProgram?.year_level != null && programCode
      ? `${programCode}${studentProgram.year_level}`
      : studentProgram?.year_level != null
        ? `Year ${studentProgram.year_level}`
        : undefined;

  const { snapshot, isLoading: academicLoading } = useStudentAcademicSnapshot(
    user?.id,
    enrolledSubjectIds,
    enrollmentsReady,
  );
  const stats = snapshot;
  const statsLoading = academicLoading;
  const recentActivity = (snapshot?.recentActivity ?? []) as RecentActivity[];
  const activityLoading = academicLoading;
  const atRiskSubjects = snapshot?.atRiskSubjects ?? [];
  const latestGradeBySubject = snapshot?.latestGradeBySubject ?? {};

  const { data: feedbackHistory = [] } = useQuery({
    queryKey: ["student-feedback-history", user?.id],
    queryFn: async () => {
      if (!user?.id) return [];
      const { data, error } = await supabase
        .from("student_feedback")
        .select("id, subject_id, created_at")
        .eq("student_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return [];
      return data ?? [];
    },
    enabled: !!user?.id,
  });

  const needsFeedback = useMemo(() => {
    const lastBySubject = new Map<string, string>();
    for (const row of feedbackHistory as any[]) {
      if (typeof row?.subject_id !== "string") continue;
      if (!lastBySubject.has(row.subject_id)) lastBySubject.set(row.subject_id, String(row.created_at ?? ""));
    }
    const risks = snapshot?.atRiskSubjects ?? [];
    const grades = snapshot?.latestGradeBySubject ?? {};
    return (risks as any[]).filter((p: any) => {
      const subjectId = p.subject_id;
      if (!subjectId) return false;
      const lastGrade = grades[subjectId] as string | undefined;
      if (!lastGrade) return false; // only ask after at least one graded submission exists
      const last = lastBySubject.get(subjectId);
      if (!last) return true;
      const gradeTs = Date.parse(lastGrade);
      const lastTs = Date.parse(last);
      if (!Number.isFinite(lastTs)) return true;
      if (Number.isFinite(gradeTs) && gradeTs > lastTs) return true; // new grades since last feedback
      // Cooldown: if no new grades, don't spam the student
      return Date.now() - lastTs > 14 * 24 * 60 * 60 * 1000;
    });
  }, [snapshot, feedbackHistory]);

  const reasonOptions = [
    "Inadequate preparation (poor study habits/time management)",
    "Lack of motivation",
    "Fear of failure",
    "External pressures (work/family/financial/health)",
    "Difficulty understanding lessons/content",
    "Missed classes / attendance issues",
    "Missing or late submissions",
    "Other",
  ];

  const feedbackTarget = useMemo(() => {
    if (!needsFeedback.length) return null;
    const preferred = feedbackSubjectId
      ? (needsFeedback as any[]).find((p: any) => p.subject_id === feedbackSubjectId) ?? null
      : null;
    return preferred ?? needsFeedback[0] ?? null;
  }, [needsFeedback, feedbackSubjectId]);
  // Show feedback when at least one subject is currently Crucial/Vulnerable (per-subject prediction)
  // and the student has recent graded activity for that subject.
  const showFeedbackPrompt = !!feedbackTarget;

  const feedbackSubjectLabel = (p: any) => {
    const subj = p?.subjects as any;
    const code = subj?.code ?? "Subject";
    const name = subj?.name ? ` — ${subj.name}` : "";
    return `${code}${name} (${riskDisplayStatus({ level: p?.risk_level, evidence: p, weights: p?.grading_weights }).label})`;
  };

  const feedbackMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Missing session");
      if (!feedbackTarget?.subject_id) throw new Error("Missing subject");
      const reasons = reasonOptions.filter((r) => selectedReasons[r]);
      if (reasons.length === 0) throw new Error("Select at least one reason.");
      return submitRiskFeedback({
        studentId: user.id,
        subjectId: feedbackTarget.subject_id,
        predictionId: feedbackTarget.id ?? null,
        riskLevel: feedbackTarget.risk_level,
        reasons,
        details: details.trim() ? details.trim() : null,
      });
    },
    onSuccess: (result) => {
      toast.success("Feedback submitted. Thank you.");
      if (result.emailError) toast.message(result.emailError);
      setFeedbackOpen(false);
      setSelectedReasons({});
      setDetails("");
      setFeedbackSubjectId(null);
      queryClient.invalidateQueries({ queryKey: ["student-feedback-history", user?.id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const statCards = [
    { title: 'Subjects', value: stats?.enrolledSubjects ?? '—', icon: BookOpen, color: 'text-primary' },
    { title: 'Attendance', value: stats?.attendanceRate ?? '—', icon: CalendarCheck, color: 'text-success' },
    { title: 'Unweighted avg', value: stats?.overallAverage ?? '—', icon: BarChart3, color: 'text-accent-foreground' },
    { title: 'Risk', value: stats?.riskStatus ?? '—', icon: Brain, color: 'text-muted-foreground' },
  ];

  const feedbackDialog = showFeedbackPrompt ? (
    <Dialog open={feedbackOpen} onOpenChange={setFeedbackOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Give feedback</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Why do you think this happened?</DialogTitle>
          <DialogDescription>
            Select the reasons that best describe your situation. This will be visible to your instructor and guidance counselor.
          </DialogDescription>
        </DialogHeader>
        {needsFeedback.length > 1 ? (
          <div className="space-y-2">
            <Label>Subject</Label>
            <Select
              value={feedbackTarget?.subject_id ?? ""}
              onValueChange={(v) => {
                setFeedbackSubjectId(v);
                setSelectedReasons({});
                setDetails("");
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(needsFeedback as any[]).map((p: any) => (
                  <SelectItem key={p.subject_id} value={p.subject_id}>
                    {feedbackSubjectLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-3">
          {reasonOptions.map((r) => (
            <div key={r} className="flex items-start gap-2">
              <Checkbox
                id={`reason-${r}`}
                checked={!!selectedReasons[r]}
                onCheckedChange={(v) => setSelectedReasons((prev) => ({ ...prev, [r]: !!v }))}
              />
              <Label htmlFor={`reason-${r}`} className="text-sm font-normal cursor-pointer">
                {r}
              </Label>
            </div>
          ))}
        </div>
        <div className="space-y-2 mt-2">
          <Label>Details (optional)</Label>
          <Textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Anything else your instructor should know?"
            className="min-h-[90px]"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setFeedbackOpen(false)}>Cancel</Button>
          <Button onClick={() => feedbackMutation.mutate()} disabled={feedbackMutation.isPending}>
            {feedbackMutation.isPending ? "Submitting..." : "Submit feedback"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  ) : null;

  return (
    <div className="space-y-4 animate-fade-in min-w-0">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {statsLoading
          ? Array.from({ length: 4 }).map((_, index) => (
              <Card key={`stats-skeleton-${index}`}>
                <CardContent className="p-4">
                  <Skeleton className="mb-2 h-3 w-2/3" />
                  <Skeleton className="h-7 w-16" />
                </CardContent>
              </Card>
            ))
          : statCards.map((stat, index) => (
              <KpiCard
                key={stat.title}
                label={stat.title}
                value={stat.value}
                icon={stat.icon}
                accent={index === 0}
              />
            ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <PageHeader
          className="lg:col-span-2"
          title="Student Dashboard"
          description="Academic overview, grades, and engagement"
          actions={
            (programCode || yearSectionLabel) ? (
              <div className="flex flex-wrap gap-2 text-xs sm:text-sm">
                {programCode && !studentProgram?.is_irregular && (
                  <Badge variant="outline" className="border-white/30 font-normal text-white">
                    {programCode}
                    {studentProgram?.programs?.name ? ` · ${studentProgram.programs.name}` : ''}
                  </Badge>
                )}
                {yearSectionLabel && (
                  <Badge variant="secondary" className="font-normal">
                    {yearSectionLabel}
                  </Badge>
                )}
              </div>
            ) : null
          }
        >
          {statsLoading ? (
            <Skeleton className="h-8 w-40 bg-white/20" />
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Brain className="h-4 w-4 text-white/80" />
                {stats?.riskLevel ? (
                  <RiskBadge level={stats.riskLevel} evidence={stats.riskEvidence} weights={stats.riskWeights} />
                ) : (
                  <span className="text-sm text-white/75">No risk classification yet</span>
                )}
                {stats?.riskSource === 'prediction' ? (
                  <Badge variant="outline" className="border-white/30 text-xs text-white">Risk Analysis</Badge>
                ) : stats?.riskSource === 'derived' && stats?.enrolledSubjects ? (
                  <Badge variant="outline" className="border-white/30 text-xs text-white">Pending analysis</Badge>
                ) : null}
              </div>
              {stats?.subjectLabel ? (
                <p className="text-sm text-white/75">
                  Latest subject: <span className="font-medium text-white">{stats.subjectLabel}</span>
                </p>
              ) : null}
              {stats?.recommendation ? (
                <p className="line-clamp-3 text-sm text-white/75">{stats.recommendation}</p>
              ) : null}
            </div>
          )}
        </PageHeader>

        <Card className="bg-card/90 border-border/70">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-base">Quick links</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 flex flex-col gap-2">
            <Button variant="outline" size="sm" className="justify-start" asChild>
              <Link to="/dashboard/my-scores">
                <BarChart3 className="h-4 w-4 mr-2" />
                View grades
              </Link>
            </Button>
            <Button variant="outline" size="sm" className="justify-start" asChild>
              <Link to="/dashboard/my-engagement">
                <CalendarCheck className="h-4 w-4 mr-2" />
                My engagement
              </Link>
            </Button>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 pt-1">
              <Bell className="h-3.5 w-3.5 shrink-0" />
              Notifications appear in the header inbox.
            </p>
          </CardContent>
        </Card>
      </div>

      {showFeedbackPrompt ? (
        <Card className="bg-card/90 border-primary/30 border-l-4">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">Feedback requested</p>
              <p className="text-sm text-muted-foreground">
                Your risk status in {(feedbackTarget.subjects as any)?.code ?? "a subject"} is{" "}
                <span className="font-medium text-foreground">
                  {riskDisplayStatus({
                    level: feedbackTarget.risk_level,
                    evidence: feedbackTarget,
                    weights: (feedbackTarget as { grading_weights?: SubjectGradingWeights | null }).grading_weights,
                  }).label}
                </span>
                . Help your instructor understand why.
              </p>
              {needsFeedback.length > 1 ? (
                <Select
                  value={feedbackTarget?.subject_id ?? ""}
                  onValueChange={(v) => {
                    setFeedbackSubjectId(v);
                    setSelectedReasons({});
                    setDetails("");
                  }}
                >
                  <SelectTrigger className="mt-1 h-8 max-w-xs text-xs">
                    <SelectValue placeholder="Choose subject" />
                  </SelectTrigger>
                  <SelectContent>
                    {(needsFeedback as any[]).map((p: any) => (
                      <SelectItem key={p.subject_id} value={p.subject_id}>
                        {feedbackSubjectLabel(p)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
            {feedbackDialog}
          </CardContent>
        </Card>
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full min-w-0">
        <TabsList className="grid w-full grid-cols-2 h-auto sm:h-10">
          <TabsTrigger value="activity" className="text-xs sm:text-sm">Activity & engagement</TabsTrigger>
          <TabsTrigger value="support" className="text-xs sm:text-sm">Interventions & help</TabsTrigger>
        </TabsList>

        <TabsContent value="activity" className="mt-3 space-y-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <StudentEngagementCard compact />
            <Card className="bg-card/90">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2 pt-4 px-4">
                <CardTitle className="text-base">Recent grades</CardTitle>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/dashboard/my-scores">All scores</Link>
                </Button>
              </CardHeader>
              <CardContent className="px-4 pb-4">
                {activityLoading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 4 }).map((_, index) => (
                      <Skeleton key={`activity-skeleton-${index}`} className="h-8 w-full" />
                    ))}
                  </div>
                ) : recentActivity.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No graded activity yet.</p>
                ) : (
                  <ul className="space-y-2 text-base max-h-[420px] overflow-y-auto pr-1">
                    {recentActivity.map((s) => {
                      const act = s.activities;
                      const subj = act?.subjects;
                      const maxScore = act?.max_score ?? 100;
                      return (
                        <li key={s.activity_id ?? s.graded_at} className="flex items-center justify-between gap-2 py-1 border-b border-border/50 last:border-0">
                          <div className="min-w-0">
                            <span className="truncate block">{subj?.code ?? '—'} — {act?.title ?? 'Activity'}</span>
                            {s.assessment_type ? (
                              <p className="text-xs text-muted-foreground truncate">{formatAssessmentTypeLabel(s.assessment_type)}</p>
                            ) : null}
                          </div>
                          <Badge variant="secondary" className="shrink-0">
                            {s.score != null
                              ? `${Math.round(
                                  gradeItemPercent({
                                    type: act?.type,
                                    assessmentType: s.assessment_type ?? act?.type,
                                    score: s.score,
                                    maxScore,
                                  }) ?? 0,
                                )}%`
                              : '—'}
                          </Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="support" className="mt-3 space-y-3">
          <CounselingReferralsCard
            referrals={counselingReferrals}
            loading={referralsLoading}
            compact
            showInstructor
            title="Academic interventions"
            description="Track whether your academic interventions are pending, approved, or rejected."
          />

          {/* Student-initiated guidance referral — NEW */}
          <GuidanceRequestButton />

          {/* Student record correction requests — NEW */}
          <MyCorrectionsList />

          {/* Parent notification preferences — NEW */}
          <ParentNotificationSettings />

          <Collapsible>
            <Card className="bg-card/90 border-border/70">
              <CollapsibleTrigger asChild>
                <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-muted/30 transition-colors rounded-lg">
                  <span className="text-sm font-medium">How scores and risk are calculated</span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent className="pt-0 text-sm text-muted-foreground space-y-2 border-t border-border/50">
                  <p>
                    {GRADING_PERCENT_HELP}
                  </p>
                  <p>
                    For each subject, your instructor can configure a grading system that must total 100%:
                    Activity + Project + Attendance + Exam (midterm + finals). Your weighted result follows those course-specific percentages.
                  </p>
                  <p>
                    Risk level is inferred from attendance, graded outputs, and completion patterns from predictions.
                    Consistently low weighted performance across subjects increases Vulnerable/Crucial status.
                  </p>
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        </TabsContent>
      </Tabs>
    </div>
  );
}
