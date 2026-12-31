import { stop } from "@/lib/sentence";
import Link from "next/link";
import { CalendarDays, Check, ImageIcon, Megaphone, Sparkles, Timer, X } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { storage } from "@/lib/storage";
import { kindOf } from "@/lib/social/media-view";
import { getPostingTimeZone } from "@/lib/social/slots";
import { SubmitButton } from "@/components/SubmitButton";
import { DeleteButton } from "@/components/DeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { MediaThumb } from "@/components/MediaThumb";
import { RowMenu, RowMenuDone } from "@/components/RowMenu";
import { Banner } from "@/components/SocialPostCard";
import { SCENARIOS, type Scenario } from "@/lib/caption-studio/prompts";
import { COUNTDOWN_STAGES, todayIn, shiftDay } from "@/lib/caption-studio/timing";
import { dayLabel, monthRange, shiftMonth } from "@/lib/caption-studio/special-days";
import { HOLIDAY_COUNTRIES, holidaysIn, isHolidayCountry, libraryCountryFor, type HolidayCountry } from "@/lib/caption-studio/holidays";
import { keywordCountry } from "@/lib/keyword-volumes";
import { readCaptionsState, captionsHref, libraryShown, writeDaysButton, pickToggleFields, batchLine, captionsControls } from "@/lib/social/more-tabs-view";
import {
  addLibraryDaysAction,
  addSpecialDayAction,
  generateBatchAction,
  pasteSpecialDaysAction,
  rollForwardAction,
  updateSpecialDayAction,
} from "@/app/actions/caption-studio";

// Caption Studio — the team's "Caption Prompts & Scenarios" doc, run by the app (Socialmonials parity, phase 3,
// 2026-10-17). Four scenarios; each generates a BATCH a person reviews before anything reaches the queue.
// Since 2026-12-11 (the owner's "Social posts' last four", after the mock-up on the third canvas) ONE screen: the
// scenarios as chips, the month's days as rows (Pick, Edit unfolds the date, checked and note), the ways of adding days
// behind one Add days menu (the library unfolds by itself while the month is empty), ONE filled write button, and the
// batches beside. The view is the address (`s`, `month`, `lib`, `add`, `edit` — lib/social/more-tabs-view.ts).

type SP = { s?: string; month?: string; lib?: string; add?: string; edit?: string; ok?: string; err?: string };
const ICONS: Record<Scenario, React.ReactNode> = {
  special_days: <CalendarDays className="w-4 h-4" />,
  campaign: <Megaphone className="w-4 h-4" />,
  images: <ImageIcon className="w-4 h-4" />,
  countdown: <Timer className="w-4 h-4" />,
};
const inputCls = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs min-h-9";
const lbl = "block text-2xs font-semibold text-[var(--mute)] mb-1";
const MENU_ITEM = "text-left px-3 py-2 rounded-md hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full text-sm font-semibold";
const PICKED = { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" };

export default async function CaptionStudioPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const controls = captionsControls(canEdit(membership.role));
  const sp = await searchParams;
  const view = readCaptionsState(sp);
  const scenario: Scenario = view.s;
  const tz = await getPostingTimeZone(workspace.id);
  const today = todayIn(tz);
  // Default to NEXT month — the doc gathers next month's days ahead of time.
  const month = monthRange(sp.month ?? "") ? sp.month! : shiftMonth(today.slice(0, 7), 1);
  const range = monthRange(month)!;

  const [days, campaigns, batches, library] = await Promise.all([
    db.specialDay.findMany({ where: { workspaceId: workspace.id, day: { gte: range.from, lte: range.to } }, orderBy: [{ day: "asc" }, { name: "asc" }] }),
    db.campaign.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { posts: true } } } }),
    db.captionBatch.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, title: true, scenario: true, status: true, createdAt: true, items: true } }),
    db.mediaItem.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "desc" }, take: 24, select: { id: true, key: true, name: true, description: true, contentType: true } }),
  ]);
  const selectedCount = days.filter((d) => d.selected).length;
  const unverified = days.filter((d) => !d.verified).length;
  const passedCount = days.filter((d) => d.day < today).length;
  // The holiday library (E-SOC-19): this month's days for one country, by rule.
  const libCountry: HolidayCountry = isHolidayCountry(sp.lib) ? sp.lib : libraryCountryFor(await keywordCountry(workspace.id));
  const libParam = isHolidayCountry(sp.lib) ? sp.lib : null;
  const showLibrary = scenario === "special_days" && libraryShown(days.length, view.add);
  const holidays = showLibrary ? holidaysIn(libCountry, range.year, Number(month.slice(5))) : [];
  const onList = new Set(days.map((d) => `${d.day}|${d.name.toLowerCase()}`));
  const here = { s: "special_days" as const, month, lib: libParam };
  const write = writeDaysButton(selectedCount);
  const batchRows = batches.map((b) => ({ b, ...batchLine(readJson<Array<{ postId: string | null; include: boolean; flags: unknown[] }>>(b.items, [])) }));
  const inReview = batchRows.filter((r) => r.inReview).length;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex items-baseline gap-x-3 gap-y-1 flex-wrap mb-3" data-page-head>
        <h1 className="font-mono text-xl font-bold leading-tight m-0">Captions</h1>
        <p className="text-xs text-[var(--mute)] m-0">Written to the house rules (a header, the caption, exactly two hashtags) for {workspace.name}{stop(workspace.name)} Each run is a batch you review before anything reaches the queue.</p>
      </div>
      {sp.ok && <Banner kind="ok" text={sp.ok} />}
      {sp.err && <Banner kind="err" text={sp.err} />}

      <div className="flex flex-wrap items-center gap-2 mb-3" role="tablist" aria-label="What to write" data-scenarios>
        {(Object.keys(SCENARIOS) as Scenario[]).map((k) => (
          <Link key={k} href={captionsHref(k === "special_days" ? here : { s: k })} role="tab" aria-selected={k === scenario}
            className="btn sm !rounded-full" style={k === scenario ? PICKED : undefined}>
            {ICONS[k]} {SCENARIOS[k].label}
          </Link>
        ))}
        <span className="flex-[1_1_16rem] text-xs text-[var(--mute)]">{SCENARIOS[scenario].blurb}</span>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-[2_1_36rem] min-w-0 flex flex-col gap-4">
          {!controls.write && <EmptyState line="Writing captions needs an editor." note="You can see the batches; an editor or admin writes and saves them." />}

          {/* ── Special days ─────────────────────────────────────────────── */}
          {controls.editDays && scenario === "special_days" && (
            <>
              <section className="card" aria-labelledby="month-days" data-month-days>
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <Link href={captionsHref({ ...here, month: shiftMonth(month, -1) })} className="btn sm !min-w-10 justify-center" aria-label="Previous month">←</Link>
                  <h2 id="month-days" className="font-mono text-base font-bold m-0">{range.label}</h2>
                  <Link href={captionsHref({ ...here, month: shiftMonth(month, 1) })} className="btn sm !min-w-10 justify-center" aria-label="Next month">→</Link>
                  <span className="text-2xs text-[var(--mute)]">{days.length} day{days.length === 1 ? "" : "s"} · {selectedCount} picked{unverified ? ` · ${unverified} date${unverified === 1 ? "" : "s"} to check` : ""}{passedCount ? ` · ${passedCount} already passed` : ""}</span>
                  <span className="flex-1" />
                  <RowMenu label="Add days" text="Add days">
                    <Link role="menuitem" href={captionsHref({ ...here, add: "one" })} className={MENU_ITEM} data-add="one">One day…<span className="text-xs font-normal text-[var(--mute)]">Its name, date and a note</span></Link>
                    <Link role="menuitem" href={captionsHref({ ...here, add: "paste" })} className={MENU_ITEM} data-add="paste">Paste a list…<span className="text-xs font-normal text-[var(--mute)]">One per line, with its date</span></Link>
                    <Link role="menuitem" href={captionsHref({ ...here, add: "library" })} className={MENU_ITEM} data-add="library">From the holiday library<span className="text-xs font-normal text-[var(--mute)]">Dated by each day&apos;s rule</span></Link>
                    <form action={rollForwardAction}>
                      <input type="hidden" name="month" value={month} />
                      <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Copying…" data-add="copy">Copy from {range.year - 1}<span className="text-xs font-normal text-[var(--mute)]">Last year&apos;s days, marked &ldquo;check the date&rdquo;</span></SubmitButton>
                      <RowMenuDone />
                    </form>
                  </RowMenu>
                </div>

                {view.add === "one" && (
                  <form action={addSpecialDayAction} className="flex flex-wrap items-end gap-2 p-3 my-2 rounded-lg bg-[var(--zebra)]" data-add-form="one">
                    <input type="hidden" name="month" value={month} />
                    <label className="text-xs flex-1 min-w-40"><span className={lbl}>Special day</span><input name="name" required maxLength={120} placeholder="Women's Entrepreneurship Day" className={`${inputCls} w-full`} /></label>
                    <label className="text-xs"><span className={lbl}>Date</span><input type="date" name="day" required defaultValue={range.from} className={inputCls} /></label>
                    <label className="text-xs flex-1 min-w-40"><span className={lbl}>Note (optional)</span><input name="note" maxLength={500} className={`${inputCls} w-full`} /></label>
                    <SubmitButton className="btn sm" pendingText="Adding…">Add</SubmitButton>
                    <Link href={captionsHref(here)} className="btn sm" aria-label="Close"><X className="w-3.5 h-3.5" /></Link>
                  </form>
                )}
                {view.add === "paste" && (
                  <form data-keep={"special-days"} action={pasteSpecialDaysAction} className="flex flex-col gap-2 p-3 my-2 rounded-lg bg-[var(--zebra)]" data-add-form="paste">
                    <input type="hidden" name="month" value={month} />
                    <label className="text-xs"><span className={lbl}>Paste a list — one per line, with its date (“Nov 19 — Women&apos;s Entrepreneurship Day”, “11/26 Thanksgiving | thank our donors”)</span>
                      <textarea name="text" rows={4} className={`${inputCls} w-full`} placeholder={"Nov 3 — Election Day\nNov 13 — World Kindness Day\nNov 26 — Thanksgiving | thank our volunteers"} /></label>
                    <div className="flex flex-wrap items-center gap-2">
                      <SubmitButton className="btn sm" pendingText="Adding…">Add these</SubmitButton>
                      <Link href={captionsHref(here)} className="btn sm">Close</Link>
                      <span className="text-2xs text-[var(--mute)]">Lines without a date are reported back, never guessed. The year is {range.year} unless a line says otherwise.</span>
                    </div>
                  </form>
                )}

                {days.length === 0 ? (
                  <p className="text-xs m-0 py-2 border-t border-[var(--line)]" data-no-days>Nothing on {range.label}&apos;s list yet. Tick days from the holiday library below, or use Add days.</p>
                ) : (
                  <ul className="m-0 p-0 list-none flex flex-col">
                    {days.map((d) => {
                      // E-SOC-19: a day already behind us can't be posted on.
                      const passed = d.day < today;
                      const editing = view.edit === d.id;
                      const fid = `sd-${d.id}`;
                      return (
                        <li key={d.id} className="border-t border-[var(--line)] first:border-t-0 py-2.5 flex flex-col gap-2" data-day={d.id} data-passed={passed ? "1" : undefined}>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" style={passed ? { opacity: 0.6 } : undefined}>
                            <form action={updateSpecialDayAction}>
                              <input type="hidden" name="id" value={d.id} />
                              <input type="hidden" name="month" value={month} />
                              {Object.entries(pickToggleFields(d)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                              <SubmitButton className="btn sm !min-w-24 justify-center" style={d.selected ? PICKED : undefined} aria-pressed={d.selected} pendingText="…" data-pick>
                                {d.selected ? <><Check className="w-3.5 h-3.5" aria-hidden /> Picked</> : "Pick"}
                              </SubmitButton>
                            </form>
                            <div className="flex-[1_1_18rem] min-w-0">
                              <div className="text-sm">
                                <span className="font-semibold">{d.name}</span>
                                <span className="text-xs text-[var(--mute)]"> · {dayLabel(d.day)}{d.selected && d.selectedBy ? ` · picked by ${d.selectedBy}` : ""}</span>
                                {passed && <span className="ml-1.5 tag" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} title="This date has already passed — a caption for it won't be posted">passed</span>}
                                {d.source === "library" && <span className="ml-1 text-2xs text-[var(--mute)]" title="Added from the holiday library — its date comes from the day's rule">· library</span>}
                              </div>
                              {d.note && <div className="text-xs text-[var(--mute)]">{d.note}</div>}
                            </div>
                            <span className="tag whitespace-nowrap" style={d.verified ? { background: "var(--green-soft)", color: "var(--green-on)" } : { background: "var(--amber-soft)", color: "var(--amber-on)" }}>{d.verified ? "date checked" : "check the date"}</span>
                            <Link href={captionsHref({ ...here, edit: editing ? null : d.id })} scroll={false} className="btn sm" aria-expanded={editing} data-edit-day>{editing ? "Close" : "Edit"}</Link>
                          </div>
                          {editing && (
                            <div className="flex flex-wrap items-end gap-2 p-3 rounded-lg bg-[var(--zebra)]" data-day-editor>
                              <form id={fid} action={updateSpecialDayAction} className="contents">
                                <input type="hidden" name="id" value={d.id} />
                                <input type="hidden" name="month" value={month} />
                                {d.selected && <input type="hidden" name="selected" value="on" />}
                                <label className="text-xs"><span className={lbl}>Date</span><input type="date" name="day" defaultValue={d.day} className={inputCls} /></label>
                                <label className="text-xs inline-flex items-center gap-1.5 min-h-9"><input type="checkbox" name="verified" defaultChecked={d.verified} className="w-4 h-4" /> Date checked</label>
                                <label className="text-xs flex-1 min-w-56"><span className={lbl}>The client&apos;s note for this day</span><input name="note" defaultValue={d.note ?? ""} maxLength={500} placeholder="e.g. mention our open house" className={`${inputCls} w-full`} /></label>
                                <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
                              </form>
                              <DeleteButton kind="specialDay" id={d.id} name={d.name} returnTo={captionsHref(here)} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* E-SOC-19: the holiday library — each date computed from its rule. Unfolded while the month is empty. */}
              {showLibrary && (
                <form action={addLibraryDaysAction} className="card" data-holiday-library>
                  <input type="hidden" name="month" value={month} />
                  <input type="hidden" name="country" value={libCountry} />
                  <div className="flex items-center gap-1.5 flex-wrap mb-2">
                    <h2 className="font-mono text-base font-bold m-0 mr-1">From the holiday library</h2>
                    {HOLIDAY_COUNTRIES.map((c) => (
                      <Link key={c.code} href={captionsHref({ ...here, lib: c.code, add: view.add })} scroll={false} className="btn sm !rounded-full" style={c.code === libCountry ? PICKED : undefined} aria-current={c.code === libCountry ? "true" : undefined}>{c.name}</Link>
                    ))}
                    <span className="flex-1" />
                    {view.add === "library" && days.length > 0 && <Link href={captionsHref(here)} className="btn sm">Close</Link>}
                  </div>
                  {holidays.length === 0 ? (
                    <p className="text-xs text-[var(--mute)] m-0">Nothing in the {HOLIDAY_COUNTRIES.find((c) => c.code === libCountry)?.name} library for {range.label}.</p>
                  ) : (
                    <>
                      <ul className="m-0 p-0 list-none grid gap-x-4 sm:grid-cols-2">
                        {holidays.map((h) => {
                          const listed = onList.has(`${h.date}|${h.name.toLowerCase()}`);
                          const passed = h.date < today;
                          return (
                            <li key={h.key} data-library-day={h.key}>
                              <label className={`text-xs flex items-start gap-2 min-h-11 py-1.5 border-t border-[var(--line)] ${listed ? "" : "cursor-pointer"}`}>
                                <input type="checkbox" name="key" value={h.key} disabled={listed} defaultChecked={false} aria-label={`Add ${h.name}`} className="mt-0.5 w-4 h-4" />
                                <span className="flex-1 min-w-0">
                                  <b>{h.name}</b> <span className="text-[var(--mute)]">· {dayLabel(h.date)} · {h.kind}</span>
                                  <span className="block text-2xs text-[var(--mute)]">{h.rule}{listed ? " · on the list" : ""}{passed ? " · passed" : ""}</span>
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                      <div className="mt-2 flex items-center gap-2 flex-wrap">
                        <SubmitButton className="btn sm" pendingText="Adding…">Add the ticked days</SubmitButton>
                        <span className="text-2xs text-[var(--mute)]">Dates come from each day&apos;s rule, so they arrive checked. A government can still move a holiday for one year — the rule beside each says what it follows.</span>
                      </div>
                    </>
                  )}
                </form>
              )}

              <form data-keep={"captions-days"} action={generateBatchAction} className="card flex flex-wrap items-end gap-2" data-write-days>
                <input type="hidden" name="scenario" value="special_days" />
                <input type="hidden" name="month" value={month} />
                <label className="text-xs flex-1 min-w-64"><span className={lbl}>Notes for the whole month (optional)</span><input name="notes" maxLength={2000} className={`${inputCls} w-full`} placeholder="e.g. keep a warm, community tone; mention the new office" /></label>
                <label className="text-xs"><span className={lbl}>Post at ({tz})</span><input type="time" name="postAt" defaultValue="08:00" className={inputCls} /></label>
                <SubmitButton className="btn primary" pendingText="Writing captions…" disabled={write.disabled}><Sparkles className="w-4 h-4" /> {write.label}</SubmitButton>
                {write.note && <span className="basis-full text-2xs text-[var(--mute)]">{write.note}</span>}
              </form>
            </>
          )}

          {/* ── Weekly campaign ──────────────────────────────────────────── */}
          {controls.write && scenario === "campaign" && (
            <form data-keep={"captions-campaign"} action={generateBatchAction} className="card flex flex-col gap-3" data-write="campaign">
              <input type="hidden" name="scenario" value="campaign" />
              <CampaignPicker campaigns={campaigns} />
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs"><span className={lbl}>How many new posts</span><input type="number" name="count" min={1} max={12} defaultValue={4} className={`${inputCls} w-20`} /></label>
                <label className="text-xs"><span className={lbl}>Post at, when scheduled ({tz})</span><input type="time" name="postAt" defaultValue="08:00" className={inputCls} /></label>
              </div>
              <MoreFold label="More: previous captions and notes">
                <PreviousCaptions />
                <Notes />
              </MoreFold>
              <div><SubmitButton className="btn primary" pendingText="Writing captions…"><Sparkles className="w-4 h-4" /> Write the new posts</SubmitButton></div>
            </form>
          )}

          {/* ── From image descriptions ──────────────────────────────────── */}
          {controls.write && scenario === "images" && (
            <form data-keep={"captions-images"} action={generateBatchAction} encType="multipart/form-data" className="card flex flex-col gap-3" data-write="images">
              <input type="hidden" name="scenario" value="images" />
              <CampaignPicker campaigns={campaigns} />
              <p className="text-2xs text-[var(--mute)] m-0">One caption per picture, written from its description — the doc&apos;s Adult Continuing Education flow. The picture is attached to its post.</p>
              {library.length > 0 && (
                <fieldset className="text-xs m-0 p-0 border-0">
                  <legend className={lbl}>From the media library — its description is used{library.some((m) => !m.description) ? " (images without one can't be picked until they have one)" : ""}</legend>
                  <div className="flex flex-wrap gap-2">
                    {library.map((m) => (
                      <label key={m.id} className={`inline-flex items-center gap-1.5 border border-[var(--line-2)] rounded-lg p-1 pr-2 ${m.description ? "cursor-pointer" : "opacity-50"}`} title={m.description ?? "No description yet"}>
                        <input type="checkbox" name="lib" value={m.id} disabled={!m.description} />
                        <MediaThumb src={storage.url(m.key)} video={kindOf(m.contentType) === "video"} alt="" className="w-10 h-10 object-cover rounded" />
                        <span className="max-w-40 truncate">{m.description ?? m.name}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex flex-wrap items-start gap-2 border-t border-[var(--line)] pt-2">
                  <span className="font-mono text-2xs text-[var(--mute)] w-14 pt-1.5">Image {i + 1}</span>
                  <input type="file" name={`img_${i}`} accept="image/png,image/jpeg,image/gif,image/webp" className="text-xs min-w-0 max-w-full" />
                  <textarea name={`desc_${i}`} aria-label="Description of the picture" rows={2} maxLength={600} placeholder="The description that came with the picture" className={`${inputCls} flex-1 min-w-0 basis-64`} />
                </div>
              ))}
              <label className="text-xs"><span className={lbl}>Post at, when scheduled ({tz})</span><input type="time" name="postAt" defaultValue="08:00" className={inputCls} /></label>
              <MoreFold label="More: previous captions and notes">
                <PreviousCaptions />
                <Notes />
              </MoreFold>
              <div><SubmitButton className="btn primary" pendingText="Writing captions…"><Sparkles className="w-4 h-4" /> Write a caption per image</SubmitButton></div>
            </form>
          )}

          {/* ── Event countdown ──────────────────────────────────────────── */}
          {controls.write && scenario === "countdown" && (
            <form data-keep={"captions-countdown"} action={generateBatchAction} className="card flex flex-col gap-3" data-write="countdown">
              <input type="hidden" name="scenario" value="countdown" />
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs flex-1 min-w-56"><span className={lbl}>Event name</span><input name="eventName" required maxLength={120} className={`${inputCls} w-full`} placeholder="Spring Open House" /></label>
                <label className="text-xs"><span className={lbl}>Event date</span><input type="date" name="eventDay" required defaultValue={shiftDay(today, 21)} className={inputCls} /></label>
                <label className="text-xs"><span className={lbl}>Posts go out at ({tz})</span><input type="time" name="postAt" defaultValue="08:00" className={inputCls} /></label>
              </div>
              <label className="text-xs"><span className={lbl}>Event details — time, place, who it&apos;s for, how to register (paste the event information)</span>
                <textarea name="event" required rows={4} maxLength={3000} className={`${inputCls} w-full`} /></label>
              <fieldset className="text-xs m-0 p-0 border-0">
                <legend className={lbl}>Countdown posts needed</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {COUNTDOWN_STAGES.map((s) => (
                    <label key={s.key} className="inline-flex items-center gap-1.5 min-h-9 cursor-pointer">
                      <input type="checkbox" name="stages" value={s.key} defaultChecked={s.key !== "announce2" && s.key !== "after"} className="w-4 h-4" /> {s.label}
                    </label>
                  ))}
                </div>
                <p className="text-2xs text-[var(--mute)] mt-1 mb-0">Each post is dated from the event day; the first announcement goes 4 weeks out (or tomorrow, if the event is sooner). Every date is editable before anything is scheduled, and stages already past are left out.</p>
              </fieldset>
              <MoreFold label="More: notes">
                <Notes />
              </MoreFold>
              <div><SubmitButton className="btn primary" pendingText="Writing the series…"><Sparkles className="w-4 h-4" /> Write the countdown</SubmitButton></div>
            </form>
          )}
        </div>

        {/* ── The batches ─────────────────────────────────────────────── */}
        <section className="card flex-[1_1_18rem] min-w-0" aria-labelledby="batches" data-batches>
          <div className="flex items-center gap-2 mb-1">
            <h2 id="batches" className="font-mono text-base font-bold m-0">Batches</h2>
            {inReview > 0 && <span className="tag">{inReview} in review</span>}
          </div>
          {batchRows.length === 0 ? (
            <p className="text-xs text-[var(--mute)] m-0">No captions written here yet. Each run makes a batch: you edit, check the flags, then schedule, queue or save it as drafts.</p>
          ) : (
            <>
              <ul className="m-0 p-0 list-none flex flex-col">
                {batchRows.map(({ b, line }) => (
                  <li key={b.id} className="border-t border-[var(--line)] first:border-t-0">
                    <Link href={`/social/captions/${b.id}`} className="flex items-start gap-2 min-h-11 py-2 hover:underline">
                      <span className="text-[var(--mute)] pt-0.5">{ICONS[b.scenario as Scenario]}</span>
                      <span className="flex-1 min-w-0 flex flex-col">
                        <span className="text-sm font-semibold">{b.title}</span>
                        <span className="text-2xs text-[var(--mute)]">{line} · {b.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="text-2xs text-[var(--mute)] m-0 mt-2">Nothing reaches the queue until a batch is saved. Open one to edit, check its flags, then schedule, queue or keep as drafts.</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function MoreFold({ label, children }: { label: string; children: React.ReactNode }) {
  // Folded, never removed: the fields inside still go with the form.
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-semibold min-h-9 flex items-center">{label}</summary>
      <div className="flex flex-col gap-3 pt-2">{children}</div>
    </details>
  );
}

function CampaignPicker({ campaigns }: { campaigns: Array<{ id: string; name: string; _count: { posts: number } }> }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      {campaigns.length > 0 && (
        <label className="text-xs"><span className={lbl}>Campaign</span>
          <select name="campaignId" defaultValue="" className={inputCls}>
            <option value="">— a new one, named here →</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c._count.posts} post{c._count.posts === 1 ? "" : "s"})</option>)}
          </select>
        </label>
      )}
      <label className="text-xs flex-1 min-w-56"><span className={lbl}>{campaigns.length ? "…or a campaign name" : "Campaign name"}</span><input name="campaignName" maxLength={120} placeholder="Kids Therapy" className={`${inputCls} w-full`} /></label>
      <span className="text-2xs text-[var(--mute)] basis-full">A campaign&apos;s last 8 posts are read automatically as the &ldquo;previous captions&rdquo; the new ones must not copy.</span>
    </div>
  );
}

function PreviousCaptions() {
  return (
    <label className="text-xs"><span className={lbl}>Previous captions to learn the style from (optional — paste them, separated by a line of ---)</span>
      <textarea name="previous" rows={4} maxLength={12000} className={`${inputCls} w-full`} placeholder={"First previous caption…\n---\nSecond previous caption…"} /></label>
  );
}

function Notes() {
  return <label className="text-xs"><span className={lbl}>Notes (optional)</span><input name="notes" maxLength={2000} className={`${inputCls} w-full`} /></label>;
}
