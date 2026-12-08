import { supabase } from "../../../platform/supabase";
import type { PendingFundingCertification } from "../../../core/web/app/features/project-setup/types";

export async function fetchPendingProjectFundingCertifications(
  orgId?: string,
): Promise<PendingFundingCertification[]> {
  if (typeof supabase.rpc !== "function") return [];
  const { data, error } = await supabase.rpc(
    "list_pending_project_funding_certifications",
    { p_org_id: orgId || null },
  );
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return [];
    throw error;
  }
  return Array.isArray(data) ? (data as PendingFundingCertification[]) : [];
}

export async function decideLegacyProjectFundingCertification(input: {
  requestId: string;
  isHeadStage: boolean;
  approve: boolean;
  reason: string;
}): Promise<void> {
  const rpcName = input.isHeadStage
    ? "decide_project_funding"
    : "certify_project_funding";
  const { error } = await supabase.rpc(rpcName, {
    p_request: input.requestId,
    p_approve: input.approve,
    p_reason: input.reason.trim(),
  });
  if (error) throw error;
}
