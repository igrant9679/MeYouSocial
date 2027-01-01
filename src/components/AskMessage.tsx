"use client";

import { useState } from "react";
import { CopyButton } from "@/components/CopyButton";

/** The message to a colleague, in the admin's own words before they copy it: Copy takes what the box says now. */
export function AskMessage({ message, url, what = "link" }: { message: string; url: string; /** What the message can't do without. */ what?: string }) {
  const [text, setText] = useState(message);
  return (
    <>
      <textarea rows={Math.max(10, message.split("\n").length + 2)} className="w-full text-xs" aria-label="The message to send; change it as you like" value={text} onChange={(e) => setText(e.target.value)} data-ask-message />
      {!text.includes(url) && <p className="text-xs m-0" style={{ color: "var(--amber-on)" }} role="status">The {what} isn&apos;t in the message any more. Put it back, or copy it on its own.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={text} label="Copy the message" />
        <CopyButton text={url} label={`Copy the ${what} only`} />
      </div>
    </>
  );
}
