"use client";

import { useState } from "react";

/**
 * Who a post or an article is sent to (2026-12-27): one of this workspace's clients, whose own page it then shows on
 * (Settings → Clients), or someone else, by a link of its own. With no client added yet it is only the name, as before.
 * Posts `clientId` ("" for someone else) and `label`; `readRecipient` in lib/share-links.ts reads both.
 */
export function ClientPicker({ clients, placeholder, autoFocus }: { clients: { id: string; name: string }[]; placeholder: string; autoFocus?: boolean }) {
  const [id, setId] = useState(clients[0]?.id ?? "");
  const name = (
    <label className="flex flex-col gap-0.5 flex-1 min-w-40">
      <span className="text-[var(--mute)]">Who</span>
      <input name="label" maxLength={80} placeholder={placeholder} autoFocus={autoFocus && !clients.length} />
    </label>
  );
  if (!clients.length) return name;
  return (
    <>
      <label className="flex flex-col gap-0.5 flex-1 min-w-40">
        <span className="text-[var(--mute)]">Send it to</span>
        <select name="clientId" value={id} onChange={(e) => setId(e.target.value)} autoFocus={autoFocus} data-client-picker="">
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}&apos;s page</option>)}
          <option value="">Someone else, by a link of its own</option>
        </select>
      </label>
      {id === "" && name}
    </>
  );
}
