import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  counselingOutcomeEmail,
  counselingOutcomeRecipient,
  counselorFollowupEmail,
  counselorFollowupRecipient,
  deliverEmail,
  emailLogKey,
} from "../_shared/notification-channels.ts";
import { emailLinkedParentsReferralUpdate } from "../_shared/parent-linked-email.ts";
import { sendBrevoEmail } from "../_shared/brevo-email.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type ReferralEvent =
  | "referral_created"
  | "referral_decided"
  | "reinstatement_requested"
  | "dropout_meeting"
  | "counseling_outcome"
  | "counselor_followup";

type EmailAudience = "student" | "counselor" | "parent";

function safeString(s: unknown): string | null {
  return typeof s === "string" && s.trim() ? s.trim() : null;
}

function normalizeEmail(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const trimmed = s.trim();
  if (!trimmed || !trimmed.includes("@")) return null;
  return trimmed;
}

function formatRiskLevel(level: string | null): string {
  if (!level) return "Unknown";
  if (level === "at_risk") return "Vulnerable";
  if (level === "critical") return "Crucial";
  if (level === "stable") return "Stable";
  if (level === "excelling") return "Excelling";
  return level;
}

function buildReferralCreatedHtml(opts: {
  studentName: string;
  studentNumber: string | null;
  subjectCode: string;
  subjectName: string;
  instructorName: string;
  riskLevel: string | null;
  riskScore: number | null;
  instructorRemarks: string | null;
  isStudentRecipient: boolean;
}) {
  const riskLine = opts.riskLevel
    ? `<p><strong>Risk classification:</strong> ${formatRiskLevel(opts.riskLevel)}${
      opts.riskScore != null ? ` (${Number(opts.riskScore).toFixed(1)}/100)` : ""
    }</p>`
    : "";

  const intro = opts.isStudentRecipient
    ? `<p>Your instructor has submitted an academic intervention for <strong>${opts.subjectCode}</strong> — ${opts.subjectName}.</p>`
    : `<p>A new academic intervention requires your review for <strong>${opts.studentName}</strong>${
      opts.studentNumber ? ` (${opts.studentNumber})` : ""
    } in <strong>${opts.subjectCode}</strong> — ${opts.subjectName}.</p>`;

  const nextSteps = opts.isStudentRecipient
    ? "<p>Your guidance counselor will review this request. You will receive another notification when a decision is made.</p>"
    : "<p>Please sign in to EDGE to review the intervention, student feedback, and instructor remarks.</p>";

  return `
    <div style="font-family: sans-serif; line-height: 1.5;">
      ${intro}
      <p><strong>Referred by:</strong> ${opts.instructorName}</p>
      ${riskLine}
      ${opts.instructorRemarks ? `<p><strong>Instructor remarks:</strong> ${opts.instructorRemarks}</p>` : ""}
      ${nextSteps}
      <p style="color:#666;font-size:12px;">EDGE — Student Risk Analysis and AI Coaching System</p>
    </div>
  `;
}

function buildReferralDecidedHtml(opts: {
  studentName: string;
  subjectCode: string;
  subjectName: string;
  decision: string;
  counselorRemarks: string | null;
  instructorRemarks: string | null;
  riskLevel: string | null;
  riskScore: number | null;
  isStudentRecipient: boolean;
}) {
  const decisionLabel = opts.decision === "approved" ? "approved" : "rejected";
  const intro = opts.isStudentRecipient
    ? `<p>Your academic intervention for <strong>${opts.subjectCode}</strong> — ${opts.subjectName} has been <strong>${decisionLabel}</strong>.</p>`
    : `<p>The academic intervention for <strong>${opts.studentName}</strong> in <strong>${opts.subjectCode}</strong> — ${opts.subjectName} has been <strong>${decisionLabel}</strong>.</p>`;

  const riskLine = opts.riskLevel
    ? `<p><strong>Risk classification:</strong> ${formatRiskLevel(opts.riskLevel)}${
      opts.riskScore != null ? ` (${Number(opts.riskScore).toFixed(1)}/100)` : ""
    }</p>`
    : "";

  const nextSteps = opts.decision === "approved"
    ? "<p>The academic intervention may now proceed. Please check EDGE for details.</p>"
    : "<p>Please check EDGE for counselor remarks and next steps.</p>";

  return `
    <div style="font-family: sans-serif; line-height: 1.5;">
      ${intro}
      ${riskLine}
      ${opts.instructorRemarks ? `<p><strong>Instructor remarks:</strong> ${opts.instructorRemarks}</p>` : ""}
      ${opts.counselorRemarks ? `<p><strong>Counselor remarks:</strong> ${opts.counselorRemarks}</p>` : ""}
      ${nextSteps}
      <p style="color:#666;font-size:12px;">EDGE — Student Risk Analysis and AI Coaching System</p>
    </div>
  `;
}

function buildDropoutCreatedHtml(opts: {
  audience: EmailAudience;
  studentName: string;
  subjectCode: string;
  subjectName: string;
  instructorName: string;
}) {
  const subject = `<strong>${opts.subjectCode}</strong>${opts.subjectName ? ` — ${opts.subjectName}` : ""}`;
  const intro =
    opts.audience === "student"
      ? `<p>You were marked inactive in ${subject}.</p><p>Please visit the guidance office for a face-to-face meeting before you can return to class.</p>`
      : opts.audience === "counselor"
        ? `<p><strong>${opts.studentName}</strong> was marked inactive in ${subject} by ${opts.instructorName}.</p><p>A face-to-face guidance meeting is required before the student can be reinstated.</p>`
        : `<p>Your student <strong>${opts.studentName}</strong> was marked inactive in ${subject}.</p><p>A guidance meeting is required before they can return.</p>`;

  return `
    <div style="font-family: sans-serif; line-height: 1.5;">
      ${intro}
      <p style="color:#666;font-size:12px;">EDGE — Student Risk Analysis and AI Coaching System</p>
    </div>
  `;
}

function buildReinstatementRequestedHtml(opts: {
  audience: EmailAudience;
  studentName: string;
  subjectCode: string;
  subjectName: string;
  instructorName: string;
}) {
  const subject = `<strong>${opts.subjectCode}</strong>${opts.subjectName ? ` — ${opts.subjectName}` : ""}`;
  const intro =
    opts.audience === "student"
      ? `<p>Your instructor requested your return to ${subject}.</p><p>Please meet your guidance counselor before classes resume.</p>`
      : opts.audience === "counselor"
        ? `<p>${opts.instructorName} requested reinstatement for <strong>${opts.studentName}</strong> in ${subject}.</p><p>Please meet the student before approving the return.</p>`
        : `<p>Your student <strong>${opts.studentName}</strong> requested to return to ${subject}.</p><p>The guidance counselor will review after a face-to-face meeting.</p>`;

  return `
    <div style="font-family: sans-serif; line-height: 1.5;">
      ${intro}
      <p style="color:#666;font-size:12px;">EDGE — Student Risk Analysis and AI Coaching System</p>
    </div>
  `;
}

function buildDropoutMeetingHtml(opts: {
  audience: EmailAudience;
  studentName: string;
  subjectCode: string;
  subjectName: string;
  counselorRemarks: string | null;
}) {
  const subject = `<strong>${opts.subjectCode}</strong>${opts.subjectName ? ` — ${opts.subjectName}` : ""}`;
  const intro =
    opts.audience === "parent"
      ? `<p>Your student <strong>${opts.studentName}</strong> is requested to meet the guidance counselor about ${subject}.</p>`
      : `<p>Your guidance counselor requests a face-to-face meeting about ${subject}.</p><p>Please visit the guidance office.</p>`;

  return `
    <div style="font-family: sans-serif; line-height: 1.5;">
      ${intro}
      ${opts.counselorRemarks ? `<p><strong>Meeting details:</strong> ${opts.counselorRemarks}</p>` : ""}
      <p style="color:#666;font-size:12px;">EDGE — Student Risk Analysis and AI Coaching System</p>
    </div>
  `;
}

function buildDropoutDecidedHtml(opts: {
  audience: EmailAudience;
  studentName: string;
  subjectCode: string;
  subjectName: string;
  decision: string;
  reinstatementRequested: boolean;
  counselorRemarks: string | null;
  instructorRemarks: string | null;
}) {
  const subject = `<strong>${opts.subjectCode}</strong>${opts.subjectName ? ` — ${opts.subjectName}` : ""}`;
  let intro: string;

  if (opts.decision === "approved") {
    intro =
      opts.audience === "student"
        ? `<p>Your guidance counselor approved your return to ${subject}. You may resume classes.</p>`
        : opts.audience === "parent"
          ? `<p>Reinstatement for <strong>${opts.studentName}</strong> in ${subject} was <strong>approved</strong>.</p>`
          : `<p><strong>${opts.studentName}</strong> may return to ${subject}. The guidance counselor approved the reinstatement.</p>`;
  } else if (opts.reinstatementRequested) {
    intro =
      opts.audience === "student"
        ? `<p>Your guidance counselor did not approve your return to ${subject}. Please contact the guidance office.</p>`
        : opts.audience === "parent"
          ? `<p>Reinstatement for <strong>${opts.studentName}</strong> in ${subject} was <strong>not approved</strong>.</p>`
          : `<p>The reinstatement request for <strong>${opts.studentName}</strong> in ${subject} was not approved.</p>`;
  } else {
    intro =
      opts.audience === "student"
        ? `<p>Your guidance counselor closed the dropout case for ${subject}.</p>`
        : opts.audience === "parent"
          ? `<p>The dropout case for <strong>${opts.studentName}</strong> in ${subject} was <strong>closed</strong>.</p>`
          : `<p>The dropout case for <strong>${opts.studentName}</strong> in ${subject} was closed.</p>`;
  }

  return `
    <div style="font-family: sans-serif; line-height: 1.5;">
      ${intro}
      ${opts.instructorRemarks ? `<p><strong>Instructor remarks:</strong> ${opts.instructorRemarks}</p>` : ""}
      ${opts.counselorRemarks ? `<p><strong>Counselor remarks:</strong> ${opts.counselorRemarks}</p>` : ""}
      <p style="color:#666;font-size:12px;">EDGE — Student Risk Analysis and AI Coaching System</p>
    </div>
  `;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sendCounselorFollowupEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  interventionId: string | null,
) {
  if (!interventionId) throw new Error("intervention_id is required");

  const { data: roleCheck } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "guidance_counselor")
    .maybeSingle();
  if (!roleCheck) throw new Error("Only guidance counselors can send counseling follow-up notifications");

  const { data: intervention, error: interventionError } = await supabase
    .from("engagement_interventions")
    .select("id, student_id, instructor_id, action_type, status, subject_id, note")
    .eq("id", interventionId)
    .maybeSingle();
  if (interventionError) throw interventionError;
  if (!intervention) throw new Error("Counseling follow-up not found");

  const studentId = counselorFollowupRecipient({
    callerIsCounselor: Boolean(roleCheck),
    callerId,
    intervention: {
      studentId: intervention.student_id,
      instructorId: intervention.instructor_id,
      actionType: intervention.action_type,
      status: intervention.status,
    },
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
  if (intervention.subject_id) {
    const { data: subject } = await supabase
      .from("subjects")
      .select("code")
      .eq("id", intervention.subject_id)
      .maybeSingle();
    subjectCode = subject?.code ?? null;
  }

  const logKey = emailLogKey("counselor_followup", intervention.id);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const email = counselorFollowupEmail({ subjectCode, message: intervention.note ?? null });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: intervention.subject_id,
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

async function sendCounselingOutcomeEmail(
  supabase: ReturnType<typeof createClient>,
  callerId: string,
  interventionId: string | null,
) {
  if (!interventionId) throw new Error("intervention_id is required");

  const { data: roleCheck } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", callerId)
    .eq("role", "guidance_counselor")
    .maybeSingle();
  if (!roleCheck) throw new Error("Only guidance counselors can send counseling outcome notifications");

  const { data: intervention, error: interventionError } = await supabase
    .from("engagement_interventions")
    .select("id, student_id, instructor_id, action_type, actor_role, status, subject_id, completed_by, note, outcome_rating")
    .eq("id", interventionId)
    .maybeSingle();
  if (interventionError) throw interventionError;
  if (!intervention) throw new Error("Counseling outcome not found");

  const studentId = counselingOutcomeRecipient({
    callerIsCounselor: Boolean(roleCheck),
    actionType: intervention.action_type,
    actorRole: intervention.actor_role,
    status: intervention.status,
    studentId: intervention.student_id,
    callerId,
    ownerId: intervention.instructor_id,
    completedBy: intervention.completed_by,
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
  if (intervention.subject_id) {
    const { data: subject } = await supabase
      .from("subjects")
      .select("code")
      .eq("id", intervention.subject_id)
      .maybeSingle();
    subjectCode = subject?.code ?? null;
  }

  const logKey = emailLogKey("counseling_outcome", intervention.id);
  const { data: existing } = await supabase
    .from("email_notifications")
    .select("id")
    .eq("student_id", studentId)
    .eq("risk_level", logKey)
    .limit(1);
  const { data: staffOutcome } = await supabase
    .from("intervention_staff_outcomes")
    .select("outcome_note")
    .eq("intervention_id", interventionId)
    .maybeSingle();

  const email = counselingOutcomeEmail({
    subjectCode,
    message: intervention.note ?? null,
    outcomeRating: intervention.outcome_rating ?? null,
    outcomeNote: staffOutcome?.outcome_note ?? null,
  });
  const delivery = await deliverEmail({
    alreadyLogged: (existing ?? []).length > 0,
    send: () => sendBrevoEmail({ to: studentEmail, subject: email.subject, html: email.html }),
    log: async () => {
      const { error: logError } = await supabase.from("email_notifications").insert({
        student_id: studentId,
        subject_id: intervention.subject_id,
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
    const event = safeString(body?.event) as ReferralEvent | null;
    const referralId = safeString(body?.referral_id);
    const counselorRemarks = safeString(body?.counselor_remarks);

    if (event === "counselor_followup") {
      return await sendCounselorFollowupEmail(supabase, user.id, safeString(body?.intervention_id));
    }
    if (event === "counseling_outcome") {
      return await sendCounselingOutcomeEmail(supabase, user.id, safeString(body?.intervention_id));
    }

    const allowedEvents: ReferralEvent[] = [
      "referral_created",
      "referral_decided",
      "reinstatement_requested",
      "dropout_meeting",
    ];
    if (!event || !allowedEvents.includes(event)) {
      throw new Error(
        "event must be referral_created, referral_decided, reinstatement_requested, or dropout_meeting",
      );
    }
    if (!referralId) throw new Error("referral_id is required");

    const { data: referral, error: referralError } = await supabase
      .from("counseling_referrals")
      .select(
        "id, student_id, subject_id, instructor_id, prediction_id, recommendation_message, status, counselor_remarks, referral_type, reinstatement_requested_at",
      )
      .eq("id", referralId)
      .maybeSingle();

    if (referralError) throw referralError;
    if (!referral) throw new Error("Referral not found");

    const isDropout = referral.referral_type === "dropout";
    const reinstatementRequested = Boolean(referral.reinstatement_requested_at);
    const isCounselorEvent = event === "referral_decided" || event === "dropout_meeting";

    if (isCounselorEvent) {
      const { data: roleCheck } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "guidance_counselor")
        .maybeSingle();
      if (!roleCheck) throw new Error("Only guidance counselors can send this notification");
    } else if (referral.instructor_id !== user.id) {
      const { data: roleCheck } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "instructor")
        .maybeSingle();
      if (!roleCheck) throw new Error("Only the referring instructor can send this notification");
    }

    if (!isDropout && event !== "referral_created" && event !== "referral_decided") {
      throw new Error("Reinstatement events only apply to dropout cases");
    }

    const profileIds = [referral.student_id, referral.instructor_id].filter(Boolean);
    const { data: profiles } = await supabase
      .from("profiles")
      .select("user_id, full_name, email, student_id")
      .in("user_id", profileIds);

    const studentProfile = profiles?.find((p) => p.user_id === referral.student_id);
    const instructorProfile = profiles?.find((p) => p.user_id === referral.instructor_id);

    const { data: subject } = await supabase
      .from("subjects")
      .select("code, name")
      .eq("id", referral.subject_id)
      .maybeSingle();

    let riskLevel: string | null = null;
    let riskScore: number | null = null;
    if (referral.prediction_id) {
      const { data: prediction } = await supabase
        .from("predictions")
        .select("risk_level, risk_score")
        .eq("id", referral.prediction_id)
        .maybeSingle();
      riskLevel = prediction?.risk_level ?? null;
      riskScore = prediction?.risk_score ?? null;
    }

    const subjectCode = subject?.code ?? "Subject";
    const subjectName = subject?.name ?? "";
    const studentName = studentProfile?.full_name ?? studentProfile?.email ?? "Student";
    const instructorName = instructorProfile?.full_name ?? instructorProfile?.email ?? "Instructor";
    const instructorRemarks = referral.recommendation_message ?? null;
    const remarks = counselorRemarks ?? referral.counselor_remarks ?? null;

    const emails: Array<{ to: string; subject: string; html: string }> = [];

    const needsCounselors =
      (isDropout && (event === "referral_created" || event === "reinstatement_requested")) ||
      (!isDropout && event === "referral_created");
    const counselorRecipients: Array<{ email: string; full_name: string | null }> = [];
    if (needsCounselors) {
      const { data: counselorRoles } = await supabase
        .from("user_roles")
        .select("user_id")
        .eq("role", "guidance_counselor");
      const counselorIds = (counselorRoles ?? []).map((r) => r.user_id).filter(Boolean);
      if (counselorIds.length > 0) {
        const { data: counselorProfiles } = await supabase
          .from("profiles")
          .select("user_id, email, full_name")
          .in("user_id", counselorIds);
        for (const counselor of counselorProfiles ?? []) {
          const counselorEmail = normalizeEmail(counselor.email);
          if (!counselorEmail) continue;
          counselorRecipients.push({ email: counselorEmail, full_name: counselor.full_name ?? null });
        }
      }
    }

    if (!isDropout) {
      if (event === "referral_created") {
        const studentEmail = normalizeEmail(studentProfile?.email);
        if (studentEmail) {
          emails.push({
            to: studentEmail,
            subject: `EDGE: Academic intervention submitted — ${subjectCode}`,
            html: buildReferralCreatedHtml({
              studentName,
              studentNumber: studentProfile?.student_id ?? null,
              subjectCode,
              subjectName,
              instructorName,
              riskLevel,
              riskScore,
              instructorRemarks,
              isStudentRecipient: true,
            }),
          });
        }

        for (const counselor of counselorRecipients) {
          emails.push({
            to: counselor.email,
            subject: `EDGE: New academic intervention — ${subjectCode}`,
            html: buildReferralCreatedHtml({
              studentName,
              studentNumber: studentProfile?.student_id ?? null,
              subjectCode,
              subjectName,
              instructorName,
              riskLevel,
              riskScore,
              instructorRemarks,
              isStudentRecipient: false,
            }),
          });
        }
      } else {
        const decision = referral.status === "approved" ? "approved" : "rejected";

        const studentEmail = normalizeEmail(studentProfile?.email);
        if (studentEmail) {
          emails.push({
            to: studentEmail,
            subject: `EDGE: Academic intervention ${decision} — ${subjectCode}`,
            html: buildReferralDecidedHtml({
              studentName,
              subjectCode,
              subjectName,
              decision,
              counselorRemarks: remarks,
              instructorRemarks,
              riskLevel,
              riskScore,
              isStudentRecipient: true,
            }),
          });
        }

        const instructorEmail = normalizeEmail(instructorProfile?.email);
        if (instructorEmail) {
          emails.push({
            to: instructorEmail,
            subject: `EDGE: Academic intervention ${decision} — ${subjectCode}`,
            html: buildReferralDecidedHtml({
              studentName,
              subjectCode,
              subjectName,
              decision,
              counselorRemarks: remarks,
              instructorRemarks,
              riskLevel,
              riskScore,
              isStudentRecipient: false,
            }),
          });
        }
      }
    } else if (event === "referral_created") {
      const studentEmail = normalizeEmail(studentProfile?.email);
      if (studentEmail) {
        emails.push({
          to: studentEmail,
          subject: `EDGE: Guidance meeting required — ${subjectCode}`,
          html: buildDropoutCreatedHtml({
            audience: "student",
            studentName,
            subjectCode,
            subjectName,
            instructorName,
          }),
        });
      }
      for (const counselor of counselorRecipients) {
        emails.push({
          to: counselor.email,
          subject: `EDGE: Dropout case — ${subjectCode}`,
          html: buildDropoutCreatedHtml({
            audience: "counselor",
            studentName,
            subjectCode,
            subjectName,
            instructorName,
          }),
        });
      }
    } else if (event === "reinstatement_requested") {
      const studentEmail = normalizeEmail(studentProfile?.email);
      if (studentEmail) {
        emails.push({
          to: studentEmail,
          subject: `EDGE: Reinstatement requested — ${subjectCode}`,
          html: buildReinstatementRequestedHtml({
            audience: "student",
            studentName,
            subjectCode,
            subjectName,
            instructorName,
          }),
        });
      }
      for (const counselor of counselorRecipients) {
        emails.push({
          to: counselor.email,
          subject: `EDGE: Reinstatement request — ${subjectCode}`,
          html: buildReinstatementRequestedHtml({
            audience: "counselor",
            studentName,
            subjectCode,
            subjectName,
            instructorName,
          }),
        });
      }
    } else if (event === "dropout_meeting") {
      const studentEmail = normalizeEmail(studentProfile?.email);
      if (studentEmail) {
        emails.push({
          to: studentEmail,
          subject: `EDGE: Guidance meeting — ${subjectCode}`,
          html: buildDropoutMeetingHtml({
            audience: "student",
            studentName,
            subjectCode,
            subjectName,
            counselorRemarks: remarks,
          }),
        });
      }
    } else {
      const decision = referral.status === "approved" ? "approved" : "rejected";
      const decisionLabel = decision === "approved" ? "approved" : reinstatementRequested ? "not approved" : "case closed";

      const studentEmail = normalizeEmail(studentProfile?.email);
      if (studentEmail) {
        emails.push({
          to: studentEmail,
          subject: `EDGE: Reinstatement ${decisionLabel} — ${subjectCode}`,
          html: buildDropoutDecidedHtml({
            audience: "student",
            studentName,
            subjectCode,
            subjectName,
            decision,
            reinstatementRequested,
            counselorRemarks: remarks,
            instructorRemarks,
          }),
        });
      }

      const instructorEmail = normalizeEmail(instructorProfile?.email);
      if (instructorEmail) {
        emails.push({
          to: instructorEmail,
          subject: `EDGE: Reinstatement ${decisionLabel} — ${subjectCode}`,
          html: buildDropoutDecidedHtml({
            audience: "counselor",
            studentName,
            subjectCode,
            subjectName,
            decision,
            reinstatementRequested,
            counselorRemarks: remarks,
            instructorRemarks,
          }),
        });
      }
    }

    try {
      await emailLinkedParentsReferralUpdate(supabase, sendBrevoEmail, {
        studentUserId: referral.student_id,
        subjectId: referral.subject_id,
        subjectCode,
        referralId,
        event: event as
          | "referral_created"
          | "referral_decided"
          | "reinstatement_requested"
          | "dropout_meeting",
        decision: event === "referral_decided"
          ? (referral.status === "approved" ? "approved" : "rejected")
          : null,
        referralType: isDropout ? "dropout" : "academic_risk",
        reinstatementRequested,
      });
    } catch (parentEmailError) {
      console.error("parent referral email failed:", parentEmailError);
    }

    const results: Array<{ to: string; success: boolean; error?: string }> = [];
    for (const email of emails) {
      try {
        await sendBrevoEmail(email);
        results.push({ to: email.to, success: true });
      } catch (err) {
        results.push({
          to: email.to,
          success: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const sent = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    return new Response(
      JSON.stringify({ success: true, sent, failed, results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("send-referral-notification error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
