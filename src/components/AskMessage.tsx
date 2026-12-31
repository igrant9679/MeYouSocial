"use client";

import { useState } from "react";
import { CopyButton } from "@/components/CopyButton";

/** The message to a colleague, in the admin's own words before they copy it: Copy takes what the box says now. */
export function AskMessage({ message, url }: { message: string; url: string }) {
  const [text, setText] = useState(message);
  return (
    <>
      <textarea rows={10} className="w-full text-xs" aria-label="The message to send; change it as you like" value={text} onChange={(e) => setText(e.target.value)} data-ask-message />
      {!text.includes(url) && <p className="text-xs m-0" style={{ color: "var(--amber-on)" }} role="status">The link isn&apos;t in the message any more. Put it back, or copy it on its own.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={text} label="Copy the message" />
        <CopyButton text={url} label="Copy the link only" />
      </div>
    </>
  );
}
