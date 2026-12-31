"use client";

import { useEffect } from "react";
import { openedLinkAction } from "@/app/actions/ask-expert";

/** Counts an opening of a link whose first article is already done: its page has no form to do it. */
export function CountOpened({ token }: { token: string }) {
  useEffect(() => { openedLinkAction(token).catch(() => {}); }, [token]);
  return null;
}
