type RpcClient = {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ error: { message?: string } | null }>;
};

/**
 * Persist a deterministic safety signal so a counselor can follow up even when the
 * student closes the chat. Best-effort by design: the caller must still return the
 * safety reply if this write fails.
 */
export async function recordSafetyEvent(
  db: RpcClient,
  category: string,
  message: string,
): Promise<void> {
  const { error } = await db.rpc("record_ai_coach_safety_event", {
    p_category: category,
    p_message: message,
  });
  if (error) throw error;
}
