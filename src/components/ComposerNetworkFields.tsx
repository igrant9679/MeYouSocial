"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileText, X } from "lucide-react";
import { pinterestBoardsAction } from "@/app/actions/social-boards";
import { TITLE_MAX, TRIAL_ENDS, firstLinkIn, readTrial, trialProblem, type PinterestBoard } from "@/lib/social/platform-options";
import { splitThread, takesThread, type ThreadOptions } from "@/lib/social/thread";
import { postLength } from "@/lib/social/text-length";
import { networkFor } from "@/lib/social/networks";
import { extrasFromFields, NEW_POLL, type ComposerFields } from "@/lib/social/composer-keep";
import { COLLABORATORS_MAX, extrasProblem, pollRules, readPeople } from "@/lib/social/post-extras";

/**
 * What one network takes beyond the text (roadmap step 4, 2026-12-25), on its card in Compose and the post editor:
 * YouTube's title, a Facebook Reel's title, Instagram's Trial reel, collaborators and
 * tagged people, Pinterest's board, title and link, LinkedIn's PDF, a poll on LinkedIn or X, and a thread on X, Threads and Bluesky.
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
    const wrong = extrasProblem(p, "Instagram", extrasFromFields(fields, provider), text, story);
    const invited = readPeople(fields.instagramCollaborators ?? "");
    const people = (name: string, label: string, value: string, patch: (v: string) => Partial<ComposerFields>) => (
      <label>
        <span className={LABEL}>{label}</span>
        <input name={name} value={value} maxLength={600} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="@name, @name" onChange={(e) => set(patch(e.target.value))} className={BOX} />
      </label>
    );
    return (
      <div className="mt-2 text-xs" data-network-fields="instagram">
        <input type="hidden" name={`fields_${provider}`} value="1" />
        <div className="grid grid-cols-1 @lg:grid-cols-2 gap-2 mb-2">
          {people("instagram_collaborators", `Collaborators to invite (up to ${COLLABORATORS_MAX})`, fields.instagramCollaborators ?? "", (v) => ({ instagramCollaborators: v }))}
          {people("instagram_tags", "People to tag", fields.instagramTags ?? "", (v) => ({ instagramTags: v }))}
        </div>
        {wrong ? <Warning>{wrong}</Warning> : invited.length > 0 && (
          <p className="text-2xs text-[var(--mute)] m-0 mb-2">Each gets an invite, and the post shows on their profile once they accept. Only public business and creator accounts can be invited; Instagram leaves out the others without saying so.</p>
        )}
        <div className={problem && !on ? "hidden" : undefined}>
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

  if (p === "linkedin") {
    return (
      <div className="mt-2 text-xs flex flex-col gap-2" data-network-fields="linkedin">
        <input type="hidden" name={`fields_${provider}`} value="1" />
        {!fields.polls?.[provider] && <DocumentPicker fields={fields} set={set} />}
        <PollFields provider={provider} label="LinkedIn" fields={fields} onChange={onChange} text={text} blocked={Boolean(fields.document || fields.documentPicked)} media={media.length > 0} />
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
      {p === "twitter" && <div className="mb-2"><PollFields provider={provider} label="X" fields={fields} onChange={onChange} text={text} blocked={Boolean(on)} media={media.length > 0} /></div>}
      {on && <input type="hidden" name={`thread_${provider}`} value={on.split} />}
      {on?.number && <input type="hidden" name={`threadnumber_${provider}`} value="on" />}
      <div className={fields.polls?.[provider] && !on ? "hidden" : "flex flex-wrap items-center gap-x-3 gap-y-1"}>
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

const Warning = ({ children }: { children: ReactNode }) => <p className="text-2xs m-0 mb-2" style={{ color: "var(--amber-on)" }} data-extras-problem="">{children}</p>;

/** A poll on LinkedIn or X. It goes out with no picture, and the other networks keep theirs. */
function PollFields({ provider, label, fields, onChange, text, blocked, media }: {
  provider: string; label: string; fields: ComposerFields; onChange: (next: (f: ComposerFields) => ComposerFields) => void;
  text: string;
  /** The network is getting a PDF or a thread, which a poll can't join. */
  blocked: boolean;
  media: boolean;
}) {
  const rules = pollRules(provider)!;
  const poll = fields.polls?.[provider];
  if (blocked && !poll) return null;
  const put = (next: typeof poll) => onChange((f) => {
    const polls = { ...f.polls };
    if (next) polls[provider] = next; else delete polls[provider];
    return { ...f, polls: Object.keys(polls).length ? polls : undefined };
  });
  // A second network's poll starts from the first one's words.
  const start = () => put({ ...(Object.values(fields.polls ?? {})[0] ?? NEW_POLL), days: 7 });
  const problem = poll ? extrasProblem(provider, label, { poll: extrasFromFields(fields, provider).poll }, text, false) : null;
  return (
    <div data-poll={provider}>
      <label className="inline-flex items-center gap-1.5 cursor-pointer">
        <input type="checkbox" checked={Boolean(poll)} onChange={(e) => (e.target.checked ? start() : put(undefined))} data-poll-on={provider} />
        Add a poll
      </label>
      {poll && (
        <div className="mt-1.5 flex flex-col gap-1.5">
          <input type="hidden" name={`poll_${provider}`} value="1" />
          {rules.question && (
            <label>
              <span className={LABEL}>Question · {poll.question.length}/{rules.question}</span>
              <input name={`poll_question_${provider}`} value={poll.question} maxLength={rules.question} onChange={(e) => put({ ...poll, question: e.target.value })} placeholder="Blank = the text's first line" className={BOX} />
            </label>
          )}
          <div className="grid grid-cols-1 @lg:grid-cols-2 gap-1.5">
            {poll.choices.map((c, i) => (
              <input key={i} name={`poll_choice_${provider}`} aria-label={`Choice ${i + 1}`} value={c} maxLength={rules.choice} placeholder={i < 2 ? `Choice ${i + 1}` : `Choice ${i + 1} (optional)`}
                onChange={(e) => put({ ...poll, choices: poll.choices.map((x, n) => (n === i ? e.target.value : x)) })} className={BOX} />
            ))}
          </div>
          <label className="inline-flex items-center gap-1 text-2xs text-[var(--mute)]">
            Open for
            <select name={`poll_days_${provider}`} value={poll.days} onChange={(e) => put({ ...poll, days: Number(e.target.value) })} className="border border-[var(--line-2)] rounded px-1 py-0.5 text-2xs">
              {rules.days.map((d) => <option key={d} value={d}>{d === 1 ? "1 day" : `${d} days`}</option>)}
            </select>
          </label>
          {problem && <Warning>{problem}</Warning>}
          <p className="text-2xs text-[var(--mute)] m-0">{rules.question ? "" : "The post's text is the question. "}{media ? `${label} takes no picture beside a poll, so this post's go to the other networks only. ` : ""}A poll can&apos;t be changed once it&apos;s out.</p>
        </div>
      )}
    </div>
  );
}

/** LinkedIn's PDF, shown there as pages people swipe through. It goes in place of the post's pictures, on LinkedIn only. */
function DocumentPicker({ fields, set }: { fields: ComposerFields; set: (patch: Partial<ComposerFields>) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { document: saved, documentPicked: picked } = fields;
  // The box was taken off the screen and drawn again: the file it held is gone, so the card mustn't say it is there.
  useEffect(() => {
    if (picked && !input.current?.files?.length) set({ documentPicked: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the box appears
  }, []);
  const file = picked ?? saved;
  const drop = () => {
    if (input.current) input.current.value = "";
    set({ document: undefined, documentPicked: undefined, documentTitle: undefined });
  };
  return (
    <div data-document={picked ? "picked" : saved ? "saved" : "none"}>
      {saved && !picked && <input type="hidden" name="linkedin_document_keep" value="1" />}
      <label className={file ? "hidden" : "btn sm cursor-pointer inline-flex"}>
        <FileText className="w-3.5 h-3.5" /> Add a PDF
        <input ref={input} type="file" name="linkedin_document" accept="application/pdf" className="sr-only" data-document-input=""
          onChange={(e) => { const f = e.target.files?.[0]; set({ documentPicked: f ? { name: f.name, bytes: f.size } : undefined }); }} />
      </label>
      {file ? (
        <div className="flex flex-col gap-1.5">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <FileText className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{file.name}</span>
            <button type="button" onClick={drop} aria-label={`Remove ${file.name}`} className="shrink-0 p-0.5"><X className="w-3.5 h-3.5" /></button>
          </span>
          <label>
            <span className={LABEL}>Title shown on LinkedIn · {(fields.documentTitle ?? "").length}/{TITLE_MAX}</span>
            <input name="linkedin_document_title" value={fields.documentTitle ?? ""} maxLength={TITLE_MAX} onChange={(e) => set({ documentTitle: e.target.value })} placeholder="Blank = the file's name" className={BOX} />
          </label>
          <p className="text-2xs text-[var(--mute)] m-0">LinkedIn shows the PDF as pages to swipe through, in place of the post&apos;s pictures. The other networks don&apos;t get it.</p>
        </div>
      ) : (
        <span className="text-2xs text-[var(--mute)] ml-2">Shown as pages people swipe through</span>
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
