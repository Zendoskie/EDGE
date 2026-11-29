import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  attendanceUpdateEmail,
  attendanceUpdateRecipient,
  authorizeFeedbackEmail,
  authorizeGradesPostedCaller,
  authorizeRiskFeedbackEmail,
  buildAttendanceUpdateEmailLogKey,
  counselingOutcomeEmail,
  deliverEmail,
  emailLogKey,
  engagementInterventionEmail,
  engagementInterventionRecipient,
  engagementOutcomeRecipient,
  enrollmentDecisionEmail,
  enrollmentDecisionLogId,
  enrollmentDecisionStudentId,
  enrollmentInstructors,
  enrollmentRequestEmail,
  enrollmentRequestLogId,
  enrollmentRequestRecipient,
  registrationRequestRejectedEmail,
  registrationRequestRejectedLogId,
  feedbackReplyEmail,
  feedbackReplyRecipient,
  finalGradeReleasedEmail,
  finalGradeReleasedLogId,
  gradesPostedEmail,
  gradesPostedLogId,
  missingActivityTitles,
  missingGradeEmail,
  missingGradeLogId,
  instructorFeedbackEmail,
  interventionStudentEmail,
  loggedInterventionRecipient,
  omitLoggedGradesPostedLines,
  responsibleFeedbackInstructor,
  riskFeedbackEmail,
  riskFeedbackInstructor,
  selectGradesPostedLines,
  shouldSendCounselingOutcomeEmail,
  validateCommittedAttendanceStatus,
} from "../_shared/notification-channels.ts";
import {
  emailLinkedParentsAttendanceUpdate,
  emailLinkedParentsFinalGrade,
  emailLinkedParentsGradesPosted,
} from "../_shared/parent-linked-email.ts";
import { sendBrevoEmail, sendBrevoEmailBatch } from "../_shared/brevo-email.ts";
import { computeSubjectWeightedGrade, type GradeItem } from "../_shared/weighted-grading.ts";
import { effectiveWeights, type GradeWeights } from "../_shared/final-grade-release.ts";
import type { FinalGradeBreakdownRow } from "../_shared/notification-channels.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type RiskLevel = "critical" | "at_risk" | "stable" | "excelling";

function normalizeEmail(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const trimmed = s.trim();
  if (!trimmed) return null;
  return trimmed;
}

function safeString(s: unknown): string | null {
  return typeof s === "string" && s.trim() ? s.trim() : null;
}

function safeRiskLevel(s: unknown): RiskLevel | null {
  if (s === "critical" || s === "at_risk" || s === "stable" || s === "excelling") return s;
  return null;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sendGradesPostedEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  subjectId: string | null,
  itemsRaw: unknown,
) {
  if (!subjectId) throw new Error("subject_id is required");
  const items = Array.isArray(itemsRaw)
    ? itemsRaw
      .map((row) => {
        const record = row && typeof row === "object" ? row as Record<string, unknown> : null;
        return {
          activityId: safeString(record?.activity_id) ?? "",
          studentId: safeString(record?.student_id) ?? "",
        };
      })
      .filter((row) => row.activityId && row.studentId)
    : [];
  if (items.length === 0) throw new Error("items are required");

  const { data: subject, error: subjectError } = await supabase
    .from("subjects")
    .select("id, code, instructor_id")
    .eq("id", subjectId)
    .maybeSingle();
  if (subjectError) throw subjectError;
  if (!authorizeGradesPostedCaller({
    callerId,
    subjectInstructorId: subject?.instructor_id ?? null,
  })) {
    throw new Error("Not allowed");
  }

  const { data: subjectActivities, error: subjectActivitiesError } = await supabase
    .from("activities")
    .select("id, title, type")
    .eq("subject_id", subjectId);
  if (subjectActivitiesError) throw subjectActivitiesError;

  const activityIds = [...new Set([
    ...items.map((item) => item.activityId),
    ...(subjectActivities ?? []).map((activity) => activity.id),
  ])];
  const { data: activities, error: activitiesError } = await supabase
    .from("activities")
    .select("id, title, subject_id, type")
    .in("id", activityIds);
  if (activitiesError) throw activitiesError;

  const activitySubjectId = new Map<string, string>();
  const titleByActivityId = new Map<string, string>();
  const typeByActivityId = new Map<string, string>();
  for (const activity of activities ?? []) {
    activitySubjectId.set(activity.id, activity.subject_id);
    titleByActivityId.set(activity.id, activity.title);
    if (activity.type) typeByActivityId.set(activity.id, activity.type);
  }

  const { data: submissions, error: submissionsError } = await supabase
    .from("submissions")
    .select("activity_id, student_id, score")
    .in("activity_id", activityIds);
  if (submissionsError) throw submissionsError;

  const scoreByPair = new Map<string, number | null>();
  for (const row of submissions ?? []) {
    if (!row.activity_id || !row.student_id) continue;
    scoreByPair.set(gradesPostedLogId(row.activity_id, row.student_id), row.score);
  }

  const lines = selectGradesPostedLines({
    items,
    activitySubjectId,
    subjectId,
    scoreByPair,
    titleByActivityId,
  });
  if (lines.length === 0) {
    return json({ success: true, sent: 0, failed: 0, skipped: true, reason: "no_recorded_score" });
  }

  const byStudent = new Map<string, typeof lines>();
  for (const line of lines) {
    const existing = byStudent.get(line.studentId) ?? [];
    existing.push(line);
    byStudent.set(line.studentId, existing);
  }

  let sent = 0;
  let failed = 0;
  let duplicates = 0;

  for (const [studentId, studentLines] of byStudent) {
    const loggedPairKeys = new Set<string>();
    for (const line of studentLines) {
      const logKey = emailLogKey("grades_posted", gradesPostedLogId(line.activityId, studentId));
      const { data: existing } = await supabase
        .from("email_notifications")
        .select("id")
        .eq("student_id", studentId)
        .eq("risk_level", logKey)
        .limit(1);
      if ((existing ?? []).length > 0) {
        loggedPairKeys.add(gradesPostedLogId(line.activityId, studentId));
      }
    }
    const pendingLines = omitLoggedGradesPostedLines(studentLines, loggedPairKeys);
    duplicates += studentLines.length - pendingLines.length;
    if (pendingLines.length === 0) continue;
    const pending = pendingLines.map((line) => ({
      ...line,
      assessmentType: typeByActivityId.get(line.activityId) ?? null,
    }));

    const { data: profile } = await supabase
      .from("profiles")
      .select("email")
      .eq("user_id", studentId)
      .maybeSingle();
    const to = normalizeEmail(profile?.email);
    if (!to) {
      failed += 1;
      continue;
    }

    const email = gradesPostedEmail(
      subject?.code,
      pending.map((line) => ({
        title: line.title,
        score: line.score,
        assessmentType: line.assessmentType,
      })),
      missingActivityTitles({
        studentId,
        activities: subjectActivities ?? [],
        scoreByPair,
      }),
    );
    const delivery = await deliverEmail({
      alreadyLogged: false,
      send: () => sendBrevoEmail({ to, subject: email.subject, html: email.html, text: email.text }),
      log: async () => {
        const rows = pending.map((line) => ({
          student_id: studentId,
          subject_id: subjectId,
          risk_level: emailLogKey("grades_posted", gradesPostedLogId(line.activityId, studentId)),
          channel: "email",
        }));
        const { error: logError } = await supabase.from("email_notifications").insert(rows);
        if (logError) throw logError;
      },
    });
    if (delivery === "failed") failed += 1;
    else if (delivery === "duplicate") duplicates += pending.length;
    else {
      sent += 1;
      const parentOutcome = await emailLinkedParentsGradesPosted(
        supabase,
        sendBrevoEmail,
        studentId,
        subjectId,
        subject?.code ?? null,
        pending,
      );
      sent += parentOutcome.sent;
      failed += parentOutcome.failed;
      duplicates += parentOutcome.duplicates;
    }
  }

  return json({
    success: true,
    sent,
    failed,
    duplicate: duplicates > 0 && sent === 0 && failed === 0,
  });
}

async function subjectOwnerContext(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  subjectId: string,
): Promise<{ code: string | null } | null> {
  const { data: subject, error } = await supabase
    .from("subjects")
    .select("code, instructor_id")
    .eq("id", subjectId)
    .maybeSingle();
  if (error) throw error;
  if (!authorizeGradesPostedCaller({ callerId, subjectInstructorId: subject?.instructor_id ?? null })) {
    return null;
  }
  return { code: subject?.code ?? null };
}

/**
 * Weighted components of the released grade, using the same math and attendance convention as
 * release-final-grades. Rows with a zero weight are dropped by the email builder.
 */
function finalGradeBreakdownRows(input: {
  studentId: string;
  activities: Array<{ id: string; type: string | null; max_score: number | null }>;
  submissions: Array<{
    activity_id: string | null;
    student_id: string | null;
    score: number | null;
    assessment_type: string | null;
  }>;
  attendanceStatuses: string[];
  savedWeights: GradeWeights | null;
}): FinalGradeBreakdownRow[] {
  const items: GradeItem[] = [];
  for (const activity of input.activities) {
    const submission = input.submissions.find(
      (row) => row.activity_id === activity.id && row.student_id === input.studentId,
    );
    if (!submission || submission.score == null) continue;
    items.push({
      type: activity.type,
      assessmentType: submission.assessment_type,
      score: Number(submission.score),
      maxScore: Number(activity.max_score),
    });
  }
  const total = input.attendanceStatuses.length;
  const present = input.attendanceStatuses.filter((s) => s === "present" || s === "late").length;
  const attendancePercent = total > 0 ? (present / total) * 100 : null;
  const grade = computeSubjectWeightedGrade({
    items,
    attendancePercent,
    weights: input.savedWeights,
  });
  const weights = effectiveWeights(input.savedWeights);
  return [
    { label: "Activity", weight: weights.activity_weight, average: grade.activityAverage },
    { label: "Project", weight: weights.project_weight, average: grade.projectAverage },
    { label: "Attendance", weight: weights.attendance_weight, average: attendancePercent },
    { label: "Exam", weight: weights.exam_weight, average: grade.examAverage },
  ].filter((row) => row.weight > 0);
}

async function sendFinalGradesReleasedEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  subjectId: string | null,
  releasesRaw: unknown,
) {
  if (!subjectId) throw new Error("subject_id is required");
  const subject = await subjectOwnerContext(supabase, callerId, subjectId);
  if (!subject) throw new Error("Not allowed");

  const releases = Array.isArray(releasesRaw)
    ? releasesRaw
      .map((row) => {
        const record = row && typeof row === "object" ? row as Record<string, unknown> : null;
        const studentId = safeString(record?.student_id);
        const grade = record?.final_grade;
        const finalGrade = typeof grade === "number" ? grade : typeof grade === "string" ? Number(grade) : NaN;
        if (!studentId || !Number.isFinite(finalGrade)) return null;
        return { studentId, finalGrade };
      })
      .filter((row): row is { studentId: string; finalGrade: number } => !!row)
    : [];
  if (releases.length === 0) throw new Error("releases are required");

  const { data: gradingSystem } = await supabase
    .from("subjects")
    .select("subject_grading_systems(activity_weight, project_weight, attendance_weight, exam_weight)")
    .eq("id", subjectId)
    .maybeSingle();
  const embeddedWeights = gradingSystem?.subject_grading_systems;
  const savedWeights = ((Array.isArray(embeddedWeights) ? embeddedWeights[0] : embeddedWeights) ?? null) as
    | GradeWeights
    | null;

  const { data: subjectActivities, error: subjectActivitiesError } = await supabase
    .from("activities")
    .select("id, type, max_score")
    .eq("subject_id", subjectId);
  if (subjectActivitiesError) throw subjectActivitiesError;
  const activityIds = (subjectActivities ?? []).map((activity) => activity.id);
  const submissions = activityIds.length === 0 ? [] : ((await supabase
    .from("submissions")
    .select("activity_id, student_id, score, assessment_type")
    .in("activity_id", activityIds)).data ?? []);
  const attendanceRows = (await supabase
    .from("attendance")
    .select("student_id, status")
    .eq("subject_id", subjectId)).data ?? [];

  let sent = 0;
  let failed = 0;
  let duplicates = 0;

  for (const release of releases) {
    const logKey = emailLogKey(
      "final_grade_released",
      finalGradeReleasedLogId(subjectId, release.studentId, release.finalGrade),
    );
    const { data: existing } = await supabase
      .from("email_notifications")
      .select("id")
      .eq("student_id", release.studentId)
      .eq("risk_level", logKey)
      .limit(1);
    if ((existing ?? []).length > 0) {
      duplicates += 1;
      continue;
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("email")
      .eq("user_id", release.studentId)
      .maybeSingle();
    const to = normalizeEmail(profile?.email);
    if (!to) {
      failed += 1;
      continue;
    }

    const breakdown = finalGradeBreakdownRows({
      studentId: release.studentId,
      activities: subjectActivities ?? [],
      submissions,
      attendanceStatuses: attendanceRows
        .filter((row) => row.student_id === release.studentId)
        .map((row) => row.status),
      savedWeights,
    });
    const email = finalGradeReleasedEmail(subject.code, release.finalGrade, breakdown);
    const delivery = await deliverEmail({
      alreadyLogged: false,
      send: () => sendBrevoEmail({ to, subject: email.subject, html: email.html, text: email.text }),
      log: async () => {
        const { error: logError } = await supabase.from("email_notifications").insert({
          student_id: release.studentId,
          subject_id: subjectId,
          risk_level: logKey,
          channel: "email",
        });
        if (logError) throw logError;
      },
    });
    // Add parent notification
    {
      const parentOutcome = await emailLinkedParentsFinalGrade(
        supabase,
        sendBrevoEmail,
        {
          studentUserId: release.studentId,
          subjectId: subjectId,
          subjectCode: subject.code ?? null,
          finalGrade: release.finalGrade,
          studentName: profile?.full_name,
        }
      );
      sent += parentOutcome.sent;
      failed += parentOutcome.failed;
      duplicates += parentOutcome.duplicates;
    }
  }

  return json({
    success: true,
    sent,
    failed,
    duplicate: duplicates > 0 && sent === 0 && failed === 0,
  });
}

async function sendMissingGradeEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  subjectId: string | null,
  activityId: string | null,
  studentId: string | null,
  subjectCode: string | null,
  message: string | null,
) {
  if (!subjectId) throw new Error("subject_id is required");
  if (!activityId) throw new Error("activity_id is required");
  if (!studentId) throw new Error("student_id is required");
  if (!message) throw new Error("body is required");

  const subject = await subjectOwnerContext(supabase, callerId, subjectId);
  if (!subject) throw new Error("Not allowed");

  const logKey = emailLogKey("missing_grade", missingGradeLogId(activityId, studentId));
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);
  if ((existing ?? []).length > 0) {
    return json({ success: true, mode: "single", duplicate: true });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("email")
    .eq("user_id", studentId)
    .maybeSingle();
  const to = normalizeEmail(profile?.email);
  if (!to) throw new Error("Student email not found");

  const email = missingGradeEmail(subjectCode ?? subject.code, message);
  const delivery = await deliverEmail({
    alreadyLogged: false,
    send: () => sendBrevoEmail({ to, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: subjectId,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });
  if (delivery === "failed") throw new Error("Email delivery failed");
  if (delivery === "duplicate") return json({ success: true, mode: "single", duplicate: true });

  return json({ success: true, mode: "single", sent: 1 });
}

async function sendRiskFeedbackEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  feedbackId: string | null,
) {
  if (!feedbackId) throw new Error("feedback_id is required");

  const { data: studentRole } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "student")
    .maybeSingle();

  const { data: feedback, error: feedbackError } = await supabase
    .from("student_feedback")
    .select("id, student_id, subject_id")
    .eq("id", feedbackId)
    .maybeSingle();
  if (feedbackError) throw feedbackError;

  const authorized = authorizeRiskFeedbackEmail({
    callerId,
    callerRole: studentRole?.role ?? null,
    feedback: feedback
      ? { studentId: feedback.student_id, subjectId: feedback.subject_id }
      : null,
  });
  if (!authorized) throw new Error("Not allowed");

  const { data: subject, error: subjectError } = await supabase
    .from("subjects")
    .select("id, code, instructor_id")
    .eq("id", authorized.subjectId)
    .maybeSingle();
  if (subjectError) throw subjectError;

  const instructorId = riskFeedbackInstructor(subject?.instructor_id);
  if (!instructorId) return json({ success: true, sent: 0, failed: 0, skipped: "no_instructor" });

  const { data: profiles } = await supabase
    .from("profiles")
    .select("user_id, email, full_name")
    .in("user_id", [authorized.studentId, instructorId]);
  const instructor = profiles?.find((profile) => profile.user_id === instructorId);
  const student = profiles?.find((profile) => profile.user_id === authorized.studentId);
  const instructorEmail = normalizeEmail(instructor?.email);
  if (!instructorEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  const logKey = emailLogKey("risk_feedback", feedbackId);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", authorized.studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const email = riskFeedbackEmail({
    studentName: student?.full_name,
    subjectCode: subject?.code,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: instructorEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: authorized.studentId,
        subject_id: authorized.subjectId,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function sendInstructorFeedbackEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  feedbackId: string | null,
) {
  if (!feedbackId) throw new Error("feedback_id is required");

  const { data: studentRole } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "student")
    .maybeSingle();

  const { data: feedback, error: feedbackError } = await supabase
    .from("student_engagement_feedback")
    .select("id, student_id, subject")
    .eq("id", feedbackId)
    .maybeSingle();
  if (feedbackError) throw feedbackError;

  const authorized = authorizeFeedbackEmail({
    callerId,
    callerRole: studentRole?.role ?? null,
    feedback: feedback ? { studentId: feedback.student_id, topic: feedback.subject } : null,
  });
  if (!authorized) throw new Error("Not allowed");

  const { data: enrollmentRows, error: enrollmentError } = await supabase
    .from("enrollments")
    .select("subjects(instructor_id, code, name)")
    .eq("student_id", authorized.studentId)
    .eq("status", "active");
  if (enrollmentError) throw enrollmentError;

  const instructorId = responsibleFeedbackInstructor(
    authorized.topic,
    enrollmentInstructors(enrollmentRows ?? []),
  );
  if (!instructorId) return json({ success: true, sent: 0, failed: 0, skipped: "ambiguous_instructor" });

  const { data: profiles } = await supabase
    .from("profiles")
    .select("user_id, email, full_name")
    .in("user_id", [authorized.studentId, instructorId]);
  const instructor = profiles?.find((profile) => profile.user_id === instructorId);
  const student = profiles?.find((profile) => profile.user_id === authorized.studentId);
  const instructorEmail = normalizeEmail(instructor?.email);
  const studentName = student?.full_name?.trim() || "A student";
  const topic = authorized.topic?.trim() || "general feedback";
  const dedupeKey = `engagement-feedback:${feedback.id}`;
  const { data: existingInbox } = await supabase
    .from("user_inbox_notifications")
    .select("id")
    .eq("user_id", instructorId)
    .eq("dedupe_key", dedupeKey)
    .limit(1);
  if ((existingInbox ?? []).length === 0) {
    const { error: inboxError } = await supabase.from("user_inbox_notifications").insert({
      user_id: instructorId,
      title: "New student feedback",
      body: `${studentName} submitted new feedback: ${topic}.`,
      source_name: studentName,
      dedupe_key: dedupeKey,
    });
    if (inboxError && inboxError.code !== "23505") throw inboxError;
  }
  if (!instructorEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  const logKey = emailLogKey("instructor_feedback", feedback.id);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", authorized.studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const email = instructorFeedbackEmail({
    studentName: student?.full_name,
    topic: authorized.topic,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: instructorEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: authorized.studentId,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function sendEngagementInterventionEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  interventionId: string | null,
) {
  if (!interventionId) throw new Error("intervention_id is required");

  const { data: intervention, error: interventionError } = await supabase
    .from("engagement_interventions")
    .select("id, student_id, instructor_id, action_type, subject_id, note")
    .eq("id", interventionId)
    .maybeSingle();
  if (interventionError) throw interventionError;

  const studentId = engagementInterventionRecipient({
    callerId,
    intervention: intervention
      ? {
        studentId: intervention.student_id,
        instructorId: intervention.instructor_id,
        actionType: intervention.action_type,
      }
      : null,
  });
  if (!studentId) throw new Error("Not allowed");

  const { data: studentProfile } = await supabase
    .from("profiles")
    .select("email")
    .eq("user_id", studentId)
    .maybeSingle();
  const studentEmail = normalizeEmail(studentProfile?.email);
  if (!studentEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  let subjectCode: string | null = null;
  if (intervention?.subject_id) {
    const { data: subject } = await supabase
      .from("subjects")
      .select("code")
      .eq("id", intervention.subject_id)
      .maybeSingle();
    subjectCode = subject?.code ?? null;
  }

  const logKey = emailLogKey("engagement_intervention", interventionId);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const email = engagementInterventionEmail({
    subjectCode,
    message: intervention?.note ?? null,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: intervention?.subject_id ?? null,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function sendEngagementOutcomeEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  interventionId: string | null,
) {
  if (!interventionId) throw new Error("intervention_id is required");

  const { data: intervention, error: interventionError } = await supabase
    .from("engagement_interventions")
    .select("id, student_id, instructor_id, action_type, actor_role, status, subject_id, completed_by, note, outcome_rating")
    .eq("id", interventionId)
    .maybeSingle();
  if (interventionError) throw interventionError;
  if (
    intervention &&
    shouldSendCounselingOutcomeEmail(intervention.action_type, intervention.actor_role)
  ) {
    throw new Error("Not allowed");
  }

  const studentId = engagementOutcomeRecipient({
    callerId,
    intervention: intervention
      ? {
        studentId: intervention.student_id,
        instructorId: intervention.instructor_id,
        status: intervention.status,
        completedBy: intervention.completed_by,
      }
      : null,
  });
  if (!studentId) throw new Error("Not allowed");

  const { data: studentProfile } = await supabase
    .from("profiles")
    .select("email")
    .eq("user_id", studentId)
    .maybeSingle();
  const studentEmail = normalizeEmail(studentProfile?.email);
  if (!studentEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  let subjectCode: string | null = null;
  if (intervention?.subject_id) {
    const { data: subject } = await supabase
      .from("subjects")
      .select("code")
      .eq("id", intervention.subject_id)
      .maybeSingle();
    subjectCode = subject?.code ?? null;
  }

  const { data: staffOutcome } = await supabase
    .from("intervention_staff_outcomes")
    .select("outcome_note")
    .eq("intervention_id", interventionId)
    .maybeSingle();

  const logKey = emailLogKey("engagement_outcome", interventionId);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const email = counselingOutcomeEmail({
    subjectCode,
    message: intervention?.note ?? null,
    outcomeRating: intervention?.outcome_rating ?? null,
    outcomeNote: staffOutcome?.outcome_note ?? null,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: intervention?.subject_id ?? null,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function sendEnrollmentRequestEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  enrollmentId: string | null,
) {
  if (!enrollmentId) throw new Error("enrollment_id is required");

  const { data: enrollment, error: enrollmentError } = await supabase
    .from("enrollments")
    .select("id, student_id, status, enrolled_at, subject_id, subjects(code, instructor_id)")
    .eq("id", enrollmentId)
    .maybeSingle();
  if (enrollmentError) throw enrollmentError;

  const subject = Array.isArray(enrollment?.subjects) ? enrollment.subjects[0] : enrollment?.subjects;
  const instructorId = enrollmentRequestRecipient({
    callerId,
    enrollment: enrollment
      ? {
        studentId: enrollment.student_id,
        status: enrollment.status,
        instructorId: subject?.instructor_id ?? null,
      }
      : null,
  });
  if (!instructorId) throw new Error("Not allowed");

  const { data: profiles } = await supabase
    .from("profiles")
    .select("user_id, email, full_name")
    .in("user_id", [enrollment!.student_id, instructorId]);
  const instructor = profiles?.find((p) => p.user_id === instructorId);
  const student = profiles?.find((p) => p.user_id === enrollment!.student_id);
  const instructorEmail = normalizeEmail(instructor?.email);
  if (!instructorEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  const logId = enrollmentRequestLogId(enrollmentId, enrollment?.enrolled_at);
  const logKey = emailLogKey("enrollment_request", logId);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", enrollment!.student_id)
    .eq("risk_level", logKey)
    .limit(1);
  const email = enrollmentRequestEmail({
    studentName: student?.full_name,
    subjectCode: subject?.code ?? null,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: instructorEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: enrollment!.student_id,
        subject_id: enrollment?.subject_id ?? null,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function instructorCanViewStudent(
  supabase: ReturnType<typeof createClient>,
  instructorId: string,
  studentId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("enrollments")
    .select("id, subjects!inner(instructor_id)")
    .eq("student_id", studentId)
    .eq("status", "active");
  if (error) return false;
  return (data ?? []).some((row: { subjects?: { instructor_id?: string } | { instructor_id?: string }[] }) => {
    const subj = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
    return subj?.instructor_id === instructorId;
  });
}

async function sendFeedbackReplyEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  kind: string | null,
  feedbackId: string | null,
) {
  if (!feedbackId || !kind) throw new Error("kind and feedback_id are required");

  const { data: roleCheck } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "instructor")
    .maybeSingle();

  if (kind === "engagement") {
    const { data: row, error } = await supabase
      .from("student_engagement_feedback")
      .select("id, student_id, subject, instructor_response")
      .eq("id", feedbackId)
      .maybeSingle();
    if (error) throw error;
    if (!row?.instructor_response?.trim()) throw new Error("Reply not found");
    if (!roleCheck) throw new Error("Not allowed");
    const canView = await instructorCanViewStudent(supabase, callerId, row.student_id);
    if (!canView) throw new Error("Not allowed");
    const studentId = row.student_id;
    const { data: studentProfile } = await supabase
      .from("profiles")
      .select("email")
      .eq("user_id", studentId)
      .maybeSingle();
    const studentEmail = normalizeEmail(studentProfile?.email);
    if (!studentEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });
    const logKey = emailLogKey("feedback_reply", `engagement:${feedbackId}`);
    const { data: existing } = await supabase
      .from("email_notifications")
      .select("id")
      .eq("student_id", studentId)
      .eq("risk_level", logKey)
      .limit(1);
    const email = feedbackReplyEmail({
      subjectLabel: row.subject,
      replyPreview: row.instructor_response,
    });
    const delivery = await deliverEmail({
      alreadyLogged: (existing ?? []).length > 0,
      send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
      log: async () => {
        const { error: logError } = await supabase.from("email_notifications").insert({
          student_id: studentId,
          risk_level: logKey,
          channel: "email",
        });
        if (logError) throw logError;
      },
    });
    if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
    if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
    return json({ success: true, sent: 1, failed: 0 });
  }

  if (kind === "struggle") {
    const { data: row, error } = await supabase
      .from("student_feedback")
      .select("id, student_id, subject_id, instructor_response, subjects(code)")
      .eq("id", feedbackId)
      .maybeSingle();
    if (error) throw error;
    if (!row?.instructor_response?.trim()) throw new Error("Reply not found");
    const subject = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
    const studentId = feedbackReplyRecipient({
      callerId,
      callerIsInstructor: Boolean(roleCheck),
      feedback: {
        studentId: row.student_id,
        instructorId: subject?.instructor_id ?? callerId,
      },
    });
    if (!studentId || subject?.instructor_id !== callerId) throw new Error("Not allowed");
    const { data: studentProfile } = await supabase
      .from("profiles")
      .select("email")
      .eq("user_id", studentId)
      .maybeSingle();
    const studentEmail = normalizeEmail(studentProfile?.email);
    if (!studentEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });
    const logKey = emailLogKey("feedback_reply", `struggle:${feedbackId}`);
    const { data: existing } = await supabase
      .from("email_notifications")
      .select("id")
      .eq("student_id", studentId)
      .eq("risk_level", logKey)
      .limit(1);
    const email = feedbackReplyEmail({
      subjectLabel: subject?.code ?? "risk feedback",
      replyPreview: row.instructor_response,
    });
    const delivery = await deliverEmail({
      alreadyLogged: (existing ?? []).length > 0,
      send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
      log: async () => {
        const { error: logError } = await supabase.from("email_notifications").insert({
          student_id: studentId,
          subject_id: row.subject_id,
          risk_level: logKey,
          channel: "email",
        });
        if (logError) throw logError;
      },
    });
    if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
    if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
    return json({ success: true, sent: 1, failed: 0 });
  }

  throw new Error("Invalid feedback kind");
}

async function sendAttendanceUpdateEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  studentId: string | null,
  subjectId: string | null,
  date: string | null,
  committedStatus: string | null,
) {
  if (!studentId || !subjectId || !date) {
    throw new Error("student_id, subject_id, and date are required");
  }

  const { data: roleCheck } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "instructor")
    .maybeSingle();

  const { data: subject } = await supabase
    .from("subjects")
    .select("code, instructor_id")
    .eq("id", subjectId)
    .maybeSingle();

  const { data: attendance, error: attendanceError } = await supabase
    .from("attendance")
    .select("id, student_id, status")
    .eq("subject_id", subjectId)
    .eq("student_id", studentId)
    .eq("date", date)
    .maybeSingle();
  if (attendanceError) throw attendanceError;

  const authorizedStudentId = attendanceUpdateRecipient({
    callerId,
    callerIsInstructor: Boolean(roleCheck),
    attendance: attendance && subject
      ? { studentId: attendance.student_id, subjectInstructorId: subject.instructor_id }
      : null,
  });
  if (!authorizedStudentId) throw new Error("Not allowed");

  const { data: studentProfile } = await supabase
    .from("profiles")
    .select("email")
    .eq("user_id", authorizedStudentId)
    .maybeSingle();
  const studentEmail = normalizeEmail(studentProfile?.email);

  if (!attendance?.id) throw new Error("Attendance record not found");
  const savedStatus = validateCommittedAttendanceStatus(attendance.status, committedStatus);

  const { data: priorLogs, error: priorLogsError } = await supabase
    .from("email_notifications")
    .select("risk_level, sent_at")
    .eq("student_id", authorizedStudentId)
    .like("risk_level", `attendance_update:${attendance.id}:%`)
    .order("sent_at", { ascending: true });
  if (priorLogsError) throw priorLogsError;

  const logKey = buildAttendanceUpdateEmailLogKey(attendance.id, savedStatus, priorLogs ?? []);
  let sent = 0;
  let failed = 0;
  let duplicates = 0;

  if (studentEmail) {
    const { data: existing } = await supabase
      .from("email_notifications")
      .select("id")
      .eq("student_id", authorizedStudentId)
      .eq("risk_level", logKey)
      .limit(1);
    const email = attendanceUpdateEmail({
      subjectCode: subject?.code ?? null,
      date,
      status: savedStatus,
    });
    const delivery = await deliverEmail({
      alreadyLogged: (existing ?? []).length > 0,
      send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
      log: async () => {
        const { error: logError } = await supabase.from("email_notifications").insert({
          student_id: authorizedStudentId,
          subject_id: subjectId,
          risk_level: logKey,
          channel: "email",
        });
        if (logError) throw logError;
      },
    });
    if (delivery === "sent") sent += 1;
    else if (delivery === "failed") failed += 1;
    else if (delivery === "duplicate") duplicates += 1;
  }

  {
    const parentOutcome = await emailLinkedParentsAttendanceUpdate(supabase, sendBrevoEmail, {
      studentUserId: authorizedStudentId,
      subjectId,
      subjectCode: subject?.code ?? null,
      date,
      status: savedStatus,
      studentAttendanceLogKey: logKey,
    });
    sent += parentOutcome.sent;
    failed += parentOutcome.failed;
    duplicates += parentOutcome.duplicates;
  }

  if (sent === 0 && failed === 0 && duplicates === 0 && !studentEmail) {
    return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });
  }
  if (failed > 0 && sent === 0) return json({ success: true, sent: 0, failed });
  if (duplicates > 0 && sent === 0 && failed === 0) {
    return json({ success: true, sent: 0, failed: 0, duplicate: true });
  }
  return json({ success: true, sent, failed });
}

async function sendLoggedInterventionEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  interventionId: string | null,
) {
  if (!interventionId) throw new Error("intervention_id is required");

  const { data: roleCheck } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "instructor")
    .maybeSingle();

  const { data: intervention, error: interventionError } = await supabase
    .from("interventions")
    .select("id, student_id, subject_id, message")
    .eq("id", interventionId)
    .maybeSingle();
  if (interventionError) throw interventionError;

  let subjectInstructorId: string | null = null;
  let subjectCode: string | null = null;
  if (intervention?.subject_id) {
    const { data: subject } = await supabase
      .from("subjects")
      .select("code, instructor_id")
      .eq("id", intervention.subject_id)
      .maybeSingle();
    subjectInstructorId = subject?.instructor_id ?? null;
    subjectCode = subject?.code ?? null;
  }

  const studentId = loggedInterventionRecipient({
    callerIsInstructor: Boolean(roleCheck),
    callerId,
    intervention: intervention
      ? { studentId: intervention.student_id, subjectInstructorId }
      : null,
  });
  if (!studentId) throw new Error("Not allowed");

  const { data: studentProfile } = await supabase
    .from("profiles")
    .select("email")
    .eq("user_id", studentId)
    .maybeSingle();
  const studentEmail = normalizeEmail(studentProfile?.email);
  if (!studentEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  const logKey = emailLogKey("logged_intervention", interventionId);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const interventionMessage = safeString((intervention as { message?: string | null } | null)?.message);
  const email = interventionStudentEmail({ subjectCode, message: interventionMessage });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: intervention?.subject_id ?? null,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function callerIsAdmin(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "admin")
    .maybeSingle();
  return Boolean(data);
}

async function sendRegistrationRejectedEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  requestId: string | null,
  kind: string | null,
) {
  if (!requestId || !kind) throw new Error("request_id and kind are required");
  if (kind !== "student" && kind !== "staff") throw new Error("kind must be student or staff");
  if (!(await callerIsAdmin(supabase, callerId))) throw new Error("Forbidden: admin role required");

  const table = kind === "student" ? "student_registration_requests" : "staff_registration_requests";
  const selectFields =
    kind === "student"
      ? "id, email, full_name, status, rejection_reason"
      : "id, email, full_name, status, rejection_reason, role";
  const { data: request, error } = await supabase
    .from(table)
    .select(selectFields)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  if (!request) throw new Error("Request not found");
  if (request.status !== "rejected") throw new Error("Request is not rejected");

  const to = normalizeEmail(request.email);
  if (!to) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  const logKey = emailLogKey("registration_rejected", registrationRequestRejectedLogId(requestId, kind));
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("risk_level", logKey)
    .limit(1);

  const roleLabel = kind === "student"
    ? "Student"
    : request.role === "guidance_counselor"
      ? "Guidance Counselor"
      : "Instructor";

  const email = registrationRequestRejectedEmail({
    fullName: request.full_name,
    roleLabel,
    rejectionReason: request.rejection_reason,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: null,
        subject_id: null,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

async function sendEnrollmentDecisionEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  enrollmentId: string | null,
) {
  if (!enrollmentId) throw new Error("enrollment_id is required");

  const { data: enrollment, error: enrollmentError } = await supabase
    .from("enrollments")
    .select("id, student_id, status, enrolled_at, subject_id, subjects(code, instructor_id)")
    .eq("id", enrollmentId)
    .maybeSingle();
  if (enrollmentError) throw enrollmentError;

  const subject = Array.isArray(enrollment?.subjects) ? enrollment.subjects[0] : enrollment?.subjects;
  const studentId = enrollmentDecisionStudentId({
    callerId,
    enrollment: enrollment
      ? {
        studentId: enrollment.student_id,
        status: enrollment.status,
        instructorId: subject?.instructor_id ?? null,
      }
      : null,
  });
  if (!studentId) throw new Error("Not allowed");

  const decision = enrollment!.status === "active" ? "approved" : "rejected";
  const { data: studentProfile } = await supabase
    .from("profiles")
    .select("email")
    .eq("user_id", studentId)
    .maybeSingle();
  const studentEmail = normalizeEmail(studentProfile?.email);
  if (!studentEmail) return json({ success: true, sent: 0, failed: 0, skipped: "no_email" });

  const logKey = emailLogKey(
    "enrollment_decision",
    enrollmentDecisionLogId(enrollmentId, decision, enrollment?.enrolled_at),
  );
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);

  const email = enrollmentDecisionEmail({
    subjectCode: subject?.code ?? null,
    decision: decision === "approved" ? "approved" : "rejected",
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: enrollment?.subject_id ?? null,
        risk_level: logKey,
        channel: "email",
      });
      if (logError) throw logError;
    },
  });

  if (delivery === "failed") return json({ success: true, sent: 0, failed: 1 });
  if (delivery === "duplicate") return json({ success: true, sent: 0, failed: 0, duplicate: true });
  return json({ success: true, sent: 1, failed: 0 });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization header");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) throw new Error("Unauthorized");

    const body = await req.json();
    if (body?.event === "grades_posted") {
      return await sendGradesPostedEmail(
        supabase,
        user.id,
        safeString(body?.subject_id),
        body?.items,
      );
    }
    if (body?.event === "final_grade_released") {
      return await sendFinalGradesReleasedEmail(
        supabase,
        user.id,
        safeString(body?.subject_id),
        body?.releases,
      );
    }
    if (body?.event === "missing_grade") {
      return await sendMissingGradeEmail(
        supabase,
        user.id,
        safeString(body?.subject_id),
        safeString(body?.activity_id),
        safeString(body?.student_id),
        safeString(body?.subject_code),
        safeString(body?.body),
      );
    }
    if (body?.event === "risk_feedback") {
      return await sendRiskFeedbackEmail(supabase, user.id, safeString(body?.feedback_id));
    }
    if (body?.event === "instructor_feedback") {
      return await sendInstructorFeedbackEmail(supabase, user.id, safeString(body?.feedback_id));
    }
    if (body?.event === "engagement_intervention") {
      return await sendEngagementInterventionEmail(supabase, user.id, safeString(body?.intervention_id));
    }
    if (body?.event === "logged_intervention") {
      return await sendLoggedInterventionEmail(supabase, user.id, safeString(body?.intervention_id));
    }
    if (body?.event === "engagement_outcome") {
      return await sendEngagementOutcomeEmail(supabase, user.id, safeString(body?.intervention_id));
    }
    if (body?.event === "enrollment_request") {
      return await sendEnrollmentRequestEmail(supabase, user.id, safeString(body?.enrollment_id));
    }
    if (body?.event === "enrollment_decision") {
      return await sendEnrollmentDecisionEmail(supabase, user.id, safeString(body?.enrollment_id));
    }
    if (body?.event === "registration_rejected") {
      return await sendRegistrationRejectedEmail(
        supabase,
        user.id,
        safeString(body?.request_id),
        safeString(body?.kind),
      );
    }
    if (body?.event === "feedback_reply") {
      return await sendFeedbackReplyEmail(
        supabase,
        user.id,
        safeString(body?.kind),
        safeString(body?.feedback_id),
      );
    }
    if (body?.event === "attendance_update") {
      return await sendAttendanceUpdateEmail(
        supabase,
        user.id,
        safeString(body?.student_id),
        safeString(body?.subject_id),
        safeString(body?.date),
        safeString(body?.status),
      );
    }

    const subjectId = safeString(body?.subject_id);
    if (subjectId) {
      const owned = await subjectOwnerContext(supabase, user.id, subjectId);
      if (!owned) throw new Error("Not allowed");
    } else {
      const { data: roleCheck } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "instructor")
        .maybeSingle();
      if (!roleCheck) throw new Error("Only instructors can send notifications");
    }
    const subjectCode = safeString(body?.subject_code);
    const subjectName = safeString(body?.subject_name);
    const message = safeString(body?.body);

    if (!subjectCode && !subjectName) throw new Error("subject_code or subject_name is required");

    const emailSubject = `EDGE: ${subjectCode || subjectName} — Important update`;
    const html = message
      ? `<p>${message.replace(/\n/g, "<br>")}</p>`
      : `<p>Your instructor has an update regarding <strong>${subjectCode || subjectName}</strong>.</p><p>Please check the EDGE platform for details.</p>`;

    // Bulk mode: { recipients: [{ to, student_id, subject_id, risk_level }] }
    if (Array.isArray(body?.recipients) && body.recipients.length > 0) {
      const recipientsRaw = body.recipients as Array<Record<string, unknown>>;
      const recipients = recipientsRaw
        .map((r) => ({
          to: normalizeEmail(r?.to),
          studentId: safeString(r?.student_id),
          subjectId: safeString(r?.subject_id),
          riskLevel: safeRiskLevel(r?.risk_level),
        }))
        .filter((r) => !!r.to) as Array<{ to: string; studentId: string | null; subjectId: string | null; riskLevel: RiskLevel | null }>;

      if (recipients.length === 0) throw new Error("recipients must include at least one valid to email");

      const batch = await sendBrevoEmailBatch(recipients.map((r) => ({ to: r.to, subject: emailSubject, html })));

      const sentCount = batch.data?.length ?? 0;
      const failedCount = batch.errors?.length ?? 0;

      // Record notifications for successfully created emails where we have IDs
      // In permissive mode, the response order aligns with input indices; errors are reported by index.
      const failedIdx = new Set((batch.errors ?? []).map((e) => e.index));
      const successRecipients = recipients.filter((_, idx) => !failedIdx.has(idx));

      const toInsert = successRecipients
        .filter((r) => r.studentId && r.subjectId && (r.riskLevel === "critical" || r.riskLevel === "at_risk"))
        .map((r) => ({
          student_id: r.studentId!,
          subject_id: r.subjectId!,
          risk_level: r.riskLevel!,
          channel: "email",
        }));
      if (toInsert.length > 0) await supabase.from("email_notifications").insert(toInsert);

      return new Response(
        JSON.stringify({
          success: true,
          mode: "bulk",
          sent: sentCount,
          failed: failedCount,
          errors: batch.errors ?? [],
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Single mode: { to, student_id, subject_id, risk_level }
    const to = normalizeEmail(body?.to);
    const riskLevel = safeRiskLevel(body?.risk_level);
    const studentId = safeString(body?.student_id);

    if (!to) throw new Error("to (student email) is required");

    const result = await sendBrevoEmail({ to, subject: emailSubject, html });

    if (studentId && subjectId && (riskLevel === "critical" || riskLevel === "at_risk")) {
      await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: subjectId,
        risk_level: riskLevel,
        channel: "email",
      });
    }

    return new Response(JSON.stringify({ success: true, mode: "single", id: result.messageId }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("send-notification error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

