"use client";

import { useEffect, useState } from "react";
import { pinterestBoardsAction } from "@/app/actions/social-boards";
import { TITLE_MAX, TRIAL_ENDS, firstLinkIn, readTrial, trialProblem, type PinterestBoard } from "@/lib/social/platform-options";
import { splitThread, takesThread, type ThreadOptions } from "@/lib/social/thread";
import { postLength } from "@/lib/social/text-length";
import { networkFor } from "@/lib/social/networks";
import type { ComposerFields } from "@/lib/social/composer-keep";

/**
 * What one network takes beyond the text (roadmap step 4, 2026-12-25), on its card in Compose and the post editor:
 * YouTube's title, a Facebook Reel's title, Instagram's Trial reel, Pinterest's board, title and link, and a thread on X, Threads and Bluesky.
 * Every value is the composer's state (kept in the browser with the rest). `fields_<NETWORK>` tells the save that this
 * card was on the form, so an emptied box clears the field and a card that wasn't drawn leaves it alone.
 */

type BoardList = { state: "loading" } | { state: "failed"; error: string } | { state: "ready"; boards: PinterestBoard[]; usual: PinterestBoard | null };

const BOX = "w-full border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs";
const LABEL = "block text-micro text-[var(--mute)] mb-0.5";

export function ComposerNetworkFields({ provider, accounts, fields, onChange, text, thread, reel, story, media, canKeepBoard }: {
  /** UPPERCASED slug. */
  provider: string;
  /** This network's ticked profiles. */
  accounts: Array<{ id: string; name: string | null }>;
  fields: ComposerFields;
  onChange: (next: (f: ComposerFields) => ComposerFields) => void;
  /** The text as this network will be sent it. */
  text: string;
  /** The posts it goes out as, when it is a thread. */
  thread: string[] | null;
  /** Facebook: it goes out as a Reel. */
  reel: boolean;
  story: boolean;
  /** The files this network will be sent. */
  media: Array<{ video: boolean }>;
  canKeepBoard: boolean;
}) {
  const p = provider.toLowerCase();
  const set = (patch: Partial<ComposerFields>) => onChange((f) => ({ ...f, ...patch }));
  const firstLine = text.split("\n").find((l) => l.trim())?.trim().slice(0, TITLE_MAX) ?? "";

  if (p === "youtube") {
    return (
      <div className="mt-2" data-network-fields="youtube">
        <input type="hidden" name={`fields_${provider}`} value="1" />
        <label>
          <span className={LABEL}>Video title · {fields.youtubeTitle.length}/{TITLE_MAX}</span>
          <input name="youtube_title" value={fields.youtubeTitle} maxLength={TITLE_MAX} onChange={(e) => set({ youtubeTitle: e.target.value })}
            placeholder={firstLine ? `Blank = the first line: ${firstLine}` : "Blank = the text's first line"} className={BOX} />
        </label>
      </div>
    );
  }

  if (p === "instagram") {
    const problem = trialProblem({ story, files: media.length, video: media.some((m) => m.video) });
    const on = fields.instagramTrial;
    return (
      <div className={problem && !on ? "hidden" : "mt-2 text-xs"} data-network-fields="instagram">
        <input type="hidden" name={`fields_${provider}`} value="1" />
        {on && <input type="hidden" name="instagram_trial" value={on} />}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={Boolean(on)} onChange={(e) => set({ instagramTrial: e.target.checked ? "MANUAL" : undefined })} data-trial-on="" />
            Trial reel
          </label>
          {on && (
            <label className="inline-flex flex-wrap items-center gap-1 text-2xs text-[var(--mute)]">
              Shared with followers by
              <select value={on} onChange={(e) => set({ instagramTrial: readTrial(e.target.value) ?? "MANUAL" })} className="border border-[var(--line-2)] rounded px-1 py-0.5 text-2xs">
                {TRIAL_ENDS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
          )}
        </div>
        {on && problem ? (
          <p className="text-2xs m-0 mt-1" style={{ color: "var(--amber-on)" }} data-trial-problem="">{problem}</p>
        ) : (
          <p className="text-2xs text-[var(--mute)] m-0 mt-1">
            {on ? "Your followers don't see it while it's a trial. The account needs at least 200 followers, or Instagram refuses it." : "Shows the Reel only to people who don't follow you."}
          </p>
        )}
      </div>
    );
  }

  if (p === "facebook") {
    return (
      <div className={reel ? "mt-2" : "hidden"} data-network-fields="facebook">
        <input type="hidden" name={`fields_${provider}`} value="1" />
        {reel ? (
          <label>
            <span className={LABEL}>Reel title (optional) · {fields.facebookTitle.length}/{TITLE_MAX}</span>
            <input name="facebook_title" value={fields.facebookTitle} maxLength={TITLE_MAX} onChange={(e) => set({ facebookTitle: e.target.value })}
              placeholder="Shown on the Reel, apart from the caption" className={BOX} />
          </label>
        ) : <input type="hidden" name="facebook_title" value={fields.facebookTitle} />}
      </div>
    );
  }

  if (p === "pinterest") {
    const link = firstLinkIn(text);
    return (
      <div className="mt-2 flex flex-col gap-2" data-network-fields="pinterest">
        <input type="hidden" name={`fields_${provider}`} value="1" />
        {accounts.map((a) => (
          <BoardPicker key={a.id} account={a} several={accounts.length > 1} canKeep={canKeepBoard}
            board={fields.boards[a.id] ?? null} onPick={(b) => onChange((f) => ({ ...f, boards: { ...f.boards, [a.id]: b } }))} />
        ))}
        <div className="grid grid-cols-1 @lg:grid-cols-2 gap-2">
          <label>
            <span className={LABEL}>Pin title · {fields.pinterestTitle.length}/{TITLE_MAX}</span>
            <input name="pinterest_title" value={fields.pinterestTitle} maxLength={TITLE_MAX} onChange={(e) => set({ pinterestTitle: e.target.value })}
              placeholder={firstLine ? `Blank = the first line: ${firstLine}` : "Blank = the text's first line"} className={BOX} />
          </label>
          <label>
            <span className={LABEL}>Where the pin leads</span>
            <input name="pinterest_link" type="url" value={fields.pinterestLink} maxLength={2000} onChange={(e) => set({ pinterestLink: e.target.value })}
              placeholder={link ? "Blank = the link in the text" : "https://… (blank = nowhere)"} className={BOX} />
          </label>
        </div>
      </div>
    );
  }

  if (!takesThread(p)) return null;
  const on = fields.threads[provider];
  const limit = networkFor(p)?.charLimit ?? 280;
  const long = postLength(p, text) > limit;
  const setThread = (t: ThreadOptions | null) => onChange((f) => {
    const threads = { ...f.threads };
    if (t) threads[provider] = t; else delete threads[provider];
    return { ...f, threads };
  });
  const asked: ThreadOptions = { split: "fit", number: true };
  return (
    <div className="mt-2 text-xs" data-network-fields={p}>
      <input type="hidden" name={`fields_${provider}`} value="1" />
      {on && <input type="hidden" name={`thread_${provider}`} value={on.split} />}
      {on?.number && <input type="hidden" name={`threadnumber_${provider}`} value="on" />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={Boolean(on)} onChange={(e) => setThread(e.target.checked ? asked : null)} data-thread-on={provider} />
          Send as a thread{!on && long ? ` of ${splitThread(p, text, asked).length}` : ""}
        </label>
        {on && (
          <>
            <select aria-label="How the thread is cut" value={on.split} onChange={(e) => setThread({ ...on, split: e.target.value === "paragraph" ? "paragraph" : "fit" })}
              className="border border-[var(--line-2)] rounded px-1 py-0.5 text-2xs">
              <option value="fit">as few posts as it needs</option>
              <option value="paragraph">a new post at each paragraph</option>
            </select>
            <label className="inline-flex items-center gap-1 text-2xs cursor-pointer">
              <input type="checkbox" checked={on.number} onChange={(e) => setThread({ ...on, number: e.target.checked })} /> number them
            </label>
          </>
        )}
      </div>
      {on && !thread && <p className="text-2xs text-[var(--mute)] m-0 mt-1">It fits in one post, so it goes out as one.</p>}
      {thread && (
        <ol className="list-none p-0 m-0 mt-1.5 flex flex-col gap-2.5" data-thread-posts={thread.length}>
          {thread.map((t, i) => {
            const n = postLength(p, t);
            return (
              <li key={i} className="border-l-2 pl-2" style={{ borderColor: n > limit ? "var(--rose)" : "var(--line-2)" }}>
                <span className="whitespace-pre-wrap break-words text-[var(--slate)]">{t}</span>
                <span className="block font-mono text-micro" style={{ color: n > limit ? "var(--rose-on)" : "var(--mute)" }}>{n}/{limit}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** One Pinterest account's board. The list is read from Pinterest when the card opens; until then the kept one stands. */
function BoardPicker({ account, several, canKeep, board, onPick }: {
  account: { id: string; name: string | null };
  several: boolean;
  canKeep: boolean;
  board: PinterestBoard | null;
  onPick: (b: PinterestBoard | null) => void;
}) {
  const [list, setList] = useState<BoardList>({ state: "loading" });
  useEffect(() => {
    let here = true;
    pinterestBoardsAction(account.id)
      .then((r) => { if (here) setList(r.ok ? { state: "ready", boards: r.boards, usual: r.usual } : { state: "failed", error: r.error }); })
      .catch(() => { if (here) setList({ state: "failed", error: "The boards couldn't be read." }); });
    return () => { here = false; };
  }, [account.id]);
  const boards = list.state === "ready" ? list.boards : [];
  // A board saved on the post that Pinterest no longer lists still shows, named for what it is.
  const gone = board && list.state === "ready" && !boards.some((b) => b.id === board.id);
  const options = board && !boards.some((b) => b.id === board.id) ? [board, ...boards] : boards;
  const usual = list.state === "ready" ? list.usual : null;
  return (
    <div data-board-picker={account.id}>
      <label>
        <span className={LABEL}>Board{several ? ` for ${account.name ?? "this account"}` : ""}</span>
        <select name={`pinterest_board_${account.id}`} value={board?.id ?? ""} className={BOX}
          onChange={(e) => onPick(options.find((b) => b.id === e.target.value) ?? null)}>
          <option value="">{list.state === "loading" ? "Reading the boards…" : usual ? `The usual board: ${usual.name}` : "The account's own default board"}</option>
          {options.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      {board && <input type="hidden" name={`pinterest_boardname_${account.id}`} value={board.name} />}
      {list.state === "failed" && <p className="text-2xs m-0 mt-1" style={{ color: "var(--amber-on)" }}>{list.error} The pin goes to the board already chosen, or the account&apos;s default.</p>}
      {list.state === "ready" && boards.length === 0 && <p className="text-2xs m-0 mt-1" style={{ color: "var(--amber-on)" }}>This account has no boards. Make one on Pinterest first: every pin needs a board.</p>}
      {gone && <p className="text-2xs m-0 mt-1" style={{ color: "var(--amber-on)" }}>Pinterest doesn&apos;t list this board any more. Pick another.</p>}
      {canKeep && board && !gone && board.id !== usual?.id && (
        <label className="inline-flex items-center gap-1.5 text-2xs mt-1 cursor-pointer">
          <input type="checkbox" name={`pinterest_usual_${account.id}`} />{" "}Use this board for every pin that doesn&apos;t name one, the engine&apos;s too
        </label>
      )}
    </div>
  );
}
