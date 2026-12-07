import { requireMembership, isPlatformOperator } from "@/lib/acl";
import { HELP_CATEGORIES } from "@/lib/help";
import { redirect } from "next/navigation";
import { answersOf, helpHref, readHelpParams } from "@/lib/help-search";
import { offeredTours } from "@/lib/guide/steps";
import { railFor } from "@/lib/nav";
import { studioState } from "@/lib/studio";
import { getGuideState } from "@/app/actions/guide";
import { HelpClient } from "./HelpClient";

// Help (2026-12-07, the owner's "Build Help", from the "Help" mock-up on the third canvas): the search box first,
// the answers by topic, one answer open beside the list (Start here while none is), and the keyboard shortcuts and
// Elsie's tours folded below. Ask Elsie is the one main button. The address says what is shown (/help?q=…&cat=…&a=…,
// lib/help-search.ts). It replaced a page of eight cards — Start here, the guide twice, quick starts, appearance,
// shortcuts, tours, links — above the questions; light or dark and the content size live in the profile now.

export const metadata = { title: "Help — MeYouSocial Publisher" };

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; a?: string }> }) {
  const sp = await searchParams;
  const { user, workspace, membership } = await requireMembership();
  const [guide, studio] = await Promise.all([getGuideState(), studioState(workspace.id)]);
  const tours = offeredTours({
    role: membership.role,
    studio: studio.on,
    rail: railFor(membership.role, studio.show).map((n) => `nav${n.href}`),
    isOperator: isPlatformOperator(user.email),
  }).map((t) => ({ id: t.id, label: t.label, blurb: t.blurb }));
  const initial = readHelpParams(sp, HELP_CATEGORIES, answersOf(HELP_CATEGORIES));
  // A link to an answer's old place (it moved topic) opens it at its new address, so the address names it.
  if (typeof sp.a === "string" && initial.a && initial.a !== sp.a) redirect(helpHref(initial));
  return (
    // Keyed on the address the server read: a link to /help?a=… from Ctrl+K while already on Help opens that answer.
    <HelpClient
      key={`${initial.q}|${initial.cat ?? ""}|${initial.a ?? ""}`}
      role={membership.role}
      initial={initial}
      tours={tours}
      tourOn={guide.enabled}
    />
  );
}
