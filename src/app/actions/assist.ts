"use server";

import { requireRole } from "@/lib/acl";
import { draftField, type AssistInput, type AssistResult } from "@/lib/assist/draft";

/** The draft buttons beside fields (components/AiAssist.tsx). One that reads the website goes through /api/assist, so that Save doesn't wait for it. */
export async function draftFieldAction(input: AssistInput): Promise<AssistResult> {
  const { workspace } = await requireRole("EDITOR");
  return draftField(workspace, input);
}
