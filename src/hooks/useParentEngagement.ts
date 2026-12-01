import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  PARENT_ENGAGEMENT_CONFIG,
  summarizeParentEngagement,
  summarizeParentEngagementByParent,
  type ParentAccountCreatedAtMap,
  type ParentEngagementSummary,
} from '@/lib/parent-engagement';

function windowStartIso(): string {
  const start = Date.now() - PARENT_ENGAGEMENT_CONFIG.windowDays * 24 * 60 * 60 * 1000;
  return new Date(start).toISOString();
}

function friendlyCheckInError(error: { code?: string; message?: string }): Error {
  if (error.code === '42P01') {
    return new Error('Parent check-ins are not enabled on this database yet.');
  }
  return error instanceof Error ? error : new Error(error.message ?? 'Could not load parent check-ins.');
}

/**
 * The signed-in parent's own check-in engagement for one linked student.
 */
export function useParentEngagement(studentId: string | undefined | null, enabled = true) {
  const { user, role } = useAuth();

  const query = useQuery({
    queryKey: ['parent-engagement', user?.id, studentId],
    enabled: enabled && role === 'parent' && !!user?.id && !!studentId,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<ParentEngagementSummary> => {
      const [viewsResult, profileResult] = await Promise.all([
        supabase
          .from('parent_student_views')
          .select('viewed_at')
          .eq('parent_user_id', user!.id)
          .eq('student_user_id', studentId!)
          .gte('viewed_at', windowStartIso())
          .order('viewed_at', { ascending: false }),
        supabase
          .from('profiles')
          .select('created_at')
          .eq('user_id', user!.id)
          .maybeSingle(),
      ]);

      if (viewsResult.error) throw friendlyCheckInError(viewsResult.error);

      // The creation date drives the first-week Active grace period. If it
      // cannot be read, fall back to normal scoring rather than failing the card.
      const accountCreatedAt = profileResult.error ? null : profileResult.data?.created_at ?? null;

      return summarizeParentEngagement(
        (viewsResult.data ?? []).map((row) => row.viewed_at),
        new Date(),
        { accountCreatedAt },
      );
    },
  });

  return {
    engagement: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error as Error | null,
    refetch: query.refetch,
  };
}

/**
 * Instructor/admin view of how often the student's linked parents check in.
 * Reports the most active parent in the rolling window.
 */
export function useStudentParentEngagement(studentId: string | undefined | null, enabled = true) {
  const query = useQuery({
    queryKey: ['student-parent-engagement', studentId],
    enabled: enabled && !!studentId,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('parent_student_views')
        .select('parent_user_id, viewed_at')
        .eq('student_user_id', studentId!)
        .gte('viewed_at', windowStartIso());

      if (error) throw friendlyCheckInError(error);

      const rows = data ?? [];
      let accountCreatedAtByParent: ParentAccountCreatedAtMap | undefined;
      const parentIds = Array.from(
        new Set(rows.map((row) => row.parent_user_id).filter((id): id is string => !!id)),
      );

      if (parentIds.length > 0) {
        const { data: parents, error: parentsError } = await supabase
          .from('profiles')
          .select('user_id, created_at')
          .in('user_id', parentIds);

        // A missing profile timestamp only disables the grace period; the
        // check-in summary itself is still shown.
        if (!parentsError) {
          accountCreatedAtByParent = new Map(
            (parents ?? []).map((parent) => [parent.user_id, parent.created_at]),
          );
        }
      }

      return summarizeParentEngagementByParent(rows, new Date(), accountCreatedAtByParent);
    },
  });

  return {
    summary: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error as Error | null,
  };
}
