import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useNotificationInbox } from "@/contexts/NotificationInboxContext";
import { normalizeReferralStatus, referralStatusLabel } from "@/lib/referral-utils";
import { resolveProfileSource } from "@/lib/notification-sources";

function invalidateReferralQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  role: string,
  subjectId?: string,
) {
  if (role === "student") {
    void queryClient.invalidateQueries({ queryKey: ["student-counseling-referrals", userId] });
  } else if (role === "instructor") {
    void queryClient.invalidateQueries({ queryKey: ["instructor-counseling-referrals", userId] });
    if (subjectId) {
      void queryClient.invalidateQueries({ queryKey: ["counseling-referrals", subjectId] });
    } else {
      void queryClient.invalidateQueries({ queryKey: ["counseling-referrals"] });
    }
  } else if (role === "guidance_counselor") {
    void queryClient.invalidateQueries({ queryKey: ["guidance-referrals", userId] });
  }
}

function notificationForReferral(
  role: string,
  eventType: string,
  row: Record<string, unknown>,
): { title: string; body: string } | null {
  const id = String(row.id ?? "");
  const status = normalizeReferralStatus(row.status);
  const subjectHint =
    typeof row.recommendation_message === "string" && row.recommendation_message.trim()
      ? row.recommendation_message.trim().slice(0, 80)
      : "your course";

  if (role === "guidance_counselor") {
    if (eventType === "INSERT" && status === "pending") {
      return {
        title: "New academic intervention",
        body: "An instructor submitted an academic intervention for your review.",
      };
    }
    return null;
  }

  if (role === "student") {
    if (eventType === "INSERT") {
      return {
        title: "Academic intervention submitted",
        body: "Your instructor submitted an academic intervention. Status: Pending.",
      };
    }
    if (eventType === "UPDATE" && (status === "approved" || status === "rejected")) {
      return {
        title: `Academic intervention ${referralStatusLabel(status).toLowerCase()}`,
        body:
          status === "approved"
            ? "Your academic intervention was approved. Your instructor may proceed with support."
            : "Your academic intervention was not approved at this time. Contact your instructor or guidance office for details.",
      };
    }
    return null;
  }

  if (role === "instructor") {
    if (eventType === "INSERT") {
      return {
        title: "Academic intervention submitted",
        body: `Intervention sent to guidance counselor. Status: Pending. ${subjectHint}`,
      };
    }
    if (eventType === "UPDATE" && (status === "approved" || status === "rejected")) {
      return {
        title: `Intervention ${referralStatusLabel(status).toLowerCase()}`,
        body:
          status === "approved"
            ? "Guidance counselor approved your academic intervention. You can now log an intervention."
            : "Guidance counselor rejected your academic intervention.",
      };
    }
  }

  return null;
}

/**
 * Realtime counseling_referrals: inbox alerts + React Query invalidation for students, instructors, and counselors.
 */
export function useReferralRealtime(
  userId: string | undefined,
  role: string | undefined,
) {
  const queryClient = useQueryClient();
  const { addNotification } = useNotificationInbox();
  const addRef = useRef(addNotification);
  addRef.current = addNotification;

  useEffect(() => {
    if (!userId || !role) return;
    if (role !== "student" && role !== "instructor" && role !== "guidance_counselor") return;

    const handleRow = async (eventType: string, row: Record<string, unknown> | undefined) => {
      if (!row) return;
      const id = String(row.id ?? "");
      const status = normalizeReferralStatus(row.status);
      const subjectId = typeof row.subject_id === "string" ? row.subject_id : undefined;

      const msg =
        role === "student" || role === "instructor" || role === "guidance_counselor"
          ? null
          : notificationForReferral(role, eventType, row);
      if (msg) {
        const actorId =
          eventType === "UPDATE" && typeof row.reviewed_by === "string"
            ? row.reviewed_by
            : typeof row.instructor_id === "string"
              ? row.instructor_id
              : null;
        const fallback =
          eventType === "UPDATE" ? "Guidance Counselor" : "Course Instructor";
        addRef.current({
          ...msg,
          dedupeKey: `referral:${id}:${status}:${eventType}`,
          sourceName: await resolveProfileSource(actorId, fallback),
        });
      }

      invalidateReferralQueries(queryClient, userId, role, subjectId);
    };

    const channelName = `edge-referral-${role}-${userId}`;
    let channel = supabase.channel(channelName);

    if (role === "student") {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "counseling_referrals",
          filter: `student_id=eq.${userId}`,
        },
        (payload) => {
          void handleRow(payload.eventType, payload.new as Record<string, unknown> | undefined);
        },
      );
    } else if (role === "instructor") {
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "counseling_referrals",
          filter: `instructor_id=eq.${userId}`,
        },
        (payload) => {
          void handleRow(payload.eventType, payload.new as Record<string, unknown> | undefined);
        },
      );
    } else if (role === "guidance_counselor") {
      // Counselors review every referral; RLS decides which rows realtime delivers.
      channel = channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "counseling_referrals",
        },
        (payload) => {
          void handleRow(payload.eventType, payload.new as Record<string, unknown> | undefined);
        },
      );
    }

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, role, queryClient]);
}
