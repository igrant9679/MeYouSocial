"use client";

import { useState, useTransition } from "react";
import { Shuffle } from "lucide-react";
import { remixTitlesAction } from "@/app/actions/ideas";

/**
 * The title box of Research's "The idea it would make" (the search screen,
 * 2026-12-05). It starts on the source's own title and a person may type over
 * it; a source saved without a title starts EMPTY (`original` ""), so an idea
 * is never named after a link. For a video with Topics it also carries the remix (E-IDE-21): two or
 * three titles that keep the hook on the Topic chosen in the same form —
 * pressing one puts it in the box.
 *
 * `typed` rides along when the box holds something a person wrote rather than
 * the original or a remix, so the idea's angle never calls a typed title a
 * remix (actions/ideas.ts `ideaFromResearchAction`).
 *
 * ⚠ Give it a `key` of the selected result: its state is the box's text, and
 * the next result must not inherit the last one's.
 */
export function ResearchIdeaTitle({ original, videoId, canRemix }: { original: string; videoId?: string; canRemix: boolean }) {
  const [value, setValue] = useState(original);
  const [titles, setTitles] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const held = value.trim();
  const typed = held !== original.trim() && !titles.includes(held);

  function remix(e: React.MouseEvent<HTMLButtonElement>) {
    const topicId = (e.currentTarget.form?.elements.namedItem("topicId") as HTMLSelectElement | null)?.value ?? "";
    setError("");
    start(async () => {
      const r = await remixTitlesAction(videoId!, topicId);
      if ("error" in r) {
        setError(r.error);
        setTitles([]);
      } else {
        setTitles(r.titles);
        if (r.titles[0]) setValue(r.titles[0]);
      }
    });
  }

  return (
    <div className="flex flex-col gap-1 min-w-0" data-title-remix>
      <label htmlFor="research-idea-title" className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">The idea it would make</label>
      <input
        id="research-idea-title"
        name="title"
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={200}
        required
        placeholder={original ? undefined : "Saved without a title — give the idea one"}
        className="text-sm w-full"
      />
      {typed && <input type="hidden" name="typed" value="1" />}
      {videoId && canRemix && (
        <div className="flex flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={remix} disabled={pending} className="btn sm !text-2xs inline-flex items-center gap-1" title="Asks for titles that keep this video's hook and change the subject to the Topic picked here">
              <Shuffle className="w-3 h-3" /> {pending ? "Remixing…" : "Remix the title for the Topic"}
            </button>
            {held !== original.trim() && (
              <button type="button" onClick={() => setValue(original)} className="text-2xs underline text-[var(--mute)]" data-remix-original>Use the original title</button>
            )}
          </span>
          {error && <p className="text-2xs m-0" style={{ color: "var(--rose-on)" }} role="alert" data-remix-error>{error}</p>}
          {titles.length > 0 && (
            <ul className="m-0 p-0 list-none flex flex-col gap-1" data-remix-choices>
              {titles.map((t) => (
                <li key={t}>
                  <button
                    type="button"
                    onClick={() => setValue(t)}
                    aria-pressed={held === t}
                    className="text-left text-2xs px-2 py-1 rounded-md border w-full"
                    style={held === t ? { background: "var(--blue-soft)", color: "var(--blue-on)", borderColor: "var(--blue)" } : { borderColor: "var(--line)" }}
                  >
                    {t}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
