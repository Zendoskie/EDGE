export type ReferralStatus = "pending" | "approved" | "rejected";
export type ReferralType = "academic_risk" | "dropout" | "guidance_request";

export function normalizeReferralType(type: unknown): ReferralType {
  if (type === "dropout") return "dropout";
  if (type === "guidance_request") return "guidance_request";
  return "academic_risk";
}

export function isDropoutReferral(row: { referral_type?: unknown } | null | undefined): boolean {
  return normalizeReferralType(row?.referral_type) === "dropout";
}

/** True for student-initiated voluntary guidance requests (not instructor academic referrals). */
export function isGuidanceRequestReferral(
  row: { referral_type?: unknown } | null | undefined,
): boolean {
  return normalizeReferralType(row?.referral_type) === "guidance_request";
}

export function normalizeReferralStatus(status: unknown): ReferralStatus {
  if (typeof status !== "string") return "pending";
  const s = status.trim().toLowerCase();
  if (s === "approved") return "approved";
  if (s === "rejected") return "rejected";
  return "pending";
}

export function referralStatusLabel(status: ReferralStatus): string {
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  return "Pending";
}

export function referralStatusVariant(
  status: ReferralStatus,
): "default" | "secondary" | "destructive" {
  if (status === "approved") return "default";
  if (status === "rejected") return "destructive";
  return "secondary";
}
