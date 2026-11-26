import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useNotificationInbox } from "@/contexts/NotificationInboxContext";
import { normalizeReferralStatus, referralStatusLabel } from "@/lib/referral-utils";
import { resolveProfileSource } from "@/lib/notification-sources";

const POLL_INTERVAL_MS = 180_000;
const SEEN_KEY_PREFIX = "edge_referral_poll_seen_";

function seenStorageKey(userId: string) {
  return `${SEEN_KEY_PREFIX}${userId}`;
}

function loadSeen(userId: string): Record<string, string> {
  try {
    const raw = sessionStorage.getItem(seenStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveSeen(userId: string, map: Record<string, string>) {
  try {
    sessionStorage.setItem(seenStorageKey(userId), JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

function notificationForStatusChange(
  role: string,
  prevStatus: string | undefined,
  status: string,
): { title: string; body: string } | null {
  const normalized = normalizeReferralStatus(status);
  const wasPending = !prevStatus || normalizeReferralStatus(prevStatus) === "pending";

  if (role === "student") {
    if (!prevStatus) {
      return {
        title: "Academic intervention submitted",
        body: "Your instructor submitted an academic intervention. Status: Pending.",
      };
    }
    if (wasPending && (normalized === "approved" || normalized === "rejected")) {
      return {
        title: `Academic intervention ${referralStatusLabel(normalized).toLowerCase()}`,
        body:
          normalized === "approved"
            ? "Your academic intervention was approved."
            : "Your academic intervention was not approved at this time.",
      };
    }
  }

  if (role === "instructor") {
    if (!prevStatus) {
      return {
        title: "Academic intervention submitted",
        body: "Intervention sent to guidance counselor. Status: Pending.",
      };
    }
    if (wasPending && (normalized === "approved" || normalized === "rejected")) {
      return {
        title: `Intervention ${referralStatusLabel(normalized).toLowerCase()}`,
        body:
          normalized === "approved"
            ? "Guidance counselor approved your academic intervention."
            : "Guidance counselor rejected your academic intervention.",
      };
    }
  }

  if (role === "guidance_counselor" && !prevStatus && normalized === "pending") {
    return {
      title: "New academic intervention",
      body: "An instructor submitted an academic intervention for your review.",
    };
  }

  return null;
}

/**
 * Polls counseling_referrals when Realtime is unavailable; detects status transitions for all roles.
 */
export function useReferralInboxPoll(userId: string | undefined, role: string | undefined) {
  const queryClient = useQueryClient();
  const { addNotification } = useNotificationInbox();
  const addRef = useRef(addNotification);
  addRef.current = addNotification;
  const seenRef = useRef<Record<string, string>>({});

  useEffect(() => {
    if (!userId || !role) return;
    if (!["student", "instructor", "guidance_counselor"].includes(role)) return;

    seenRef.current = loadSeen(userId);

    let cancelled = false;

    const poll = async () => {
      try {
        let query = supabase
          .from("counseling_referrals")
          .select("id, status, created_at, instructor_id, reviewed_by")
          .order("created_at", { ascending: false })
          .limit(50);

        if (role === "student") query = query.eq("student_id", userId);
        else if (role === "instructor") query = query.eq("instructor_id", userId);
        else query = query.eq("status", "pending");

        const { data, error } = await query;
        if (error || cancelled) return;

        const seen = { ...seenRef.current };
        const isInitialSeed = Object.keys(seen).length === 0;
        let changed = false;

        for (const row of data ?? []) {
          const referral = row as {
            id?: string;
            status?: string;
            instructor_id?: string | null;
            reviewed_by?: string | null;
          };
          const id = String(referral.id ?? "");
          const status = String(referral.status ?? "pending");
          const prev = seen[id];

          if (prev === undefined) {
            seen[id] = status;
            changed = true;
            continue;
          }

          if (prev !== status) {
            const msg =
              role === "student" || role === "instructor"
                ? null
                : notificationForStatusChange(role, prev, status);
            if (msg) {
              addRef.current({
                ...msg,
                dedupeKey: `referral-poll:${id}:${status}`,
                sourceName: await resolveProfileSource(
                  referral.reviewed_by ?? referral.instructor_id,
                  referral.reviewed_by ? "Guidance Counselor" : "Course Instructor",
                ),
              });
            }
            seen[id] = status;
            changed = true;
          }
        }

        if (role === "guidance_counselor") {
          const pendingIds = new Set(
            (data ?? []).map((row) => String((row as { id?: string }).id ?? "")).filter(Boolean),
          );
          for (const [id, status] of Object.entries(seen)) {
            if (normalizeReferralStatus(status) === "pending" && !pendingIds.has(id)) {
              seen[id] = "decided";
              changed = true;
            }
          }
        }

        if (changed) {
          seenRef.current = seen;
          saveSeen(userId, seen);
          if (role === "student") {
            void queryClient.invalidateQueries({ queryKey: ["student-counseling-referrals", userId] });
          } else if (role === "instructor") {
            void queryClient.invalidateQueries({ queryKey: ["instructor-counseling-referrals", userId] });
            void queryClient.invalidateQueries({ queryKey: ["counseling-referrals"] });
          } else {
            void queryClient.invalidateQueries({ queryKey: ["guidance-referrals", userId] });
          }
        }
      } catch (e) {
        console.warn("useReferralInboxPoll:", e);
      }
    };

    void poll();
    const id = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [userId, role, queryClient]);
}
