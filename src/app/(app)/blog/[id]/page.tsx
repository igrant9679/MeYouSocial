import { LanguageVersions, TranslationNotice } from "./LanguageVersions";
import { NewsletterCard } from "./NewsletterCard";
import { wrongVisitsHere } from "@/lib/analytics/ga4-site";
import { emailSentence, emailVisitsForPost } from "@/lib/email-visits";
import { inkOn, normHex } from "@/lib/images/social-frame";
import { EMAIL_COLOR, readNewsletter } from "@/lib/newsletter-text";
import { postOfSlides } from "@/lib/slides";
import { readStored as readSlides } from "@/lib/slides-text";
import { SlidesCard } from "./SlidesCard";
import { VideoScriptCard } from "./VideoScriptCard";
import { SourceFinder } from "@/components/SourceFinder";
import { TakeOut } from "@/components/TakeOut";
import { outLine, takenOutOf } from "@/lib/draft-claims";
import { unsourcedArticles } from "@/lib/unsourced";
import { UnsourcedList } from "@/components/Unsourced";
import { BrokenDescription } from "@/components/BrokenDescriptions";
import { brokenDescriptions } from "@/lib/broken-descriptions";
import Link from "next/link";
import { DiffRows } from "@/components/DiffView";
import { compareWithLive } from "@/lib/wp-update";
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, MonitorSmartphone, ShieldCheck, Sparkles, Trash2, X, Send } from "lucide-react";
import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { ARTICLE_CHECK_ID, articleReason } from "@/lib/article-brand";
import { publishStops, runBlogChecks } from "@/lib/blog-checks";
import { BrandReason } from "@/components/BrandReason";
import { bodyHash, lostDay, overrideHolds, stopsPublishing } from "@/lib/blog-gates";
import { formatInZone, getPostingTimeZone, toZonedInput } from "@/lib/social/slots";
import { contentScore } from "@/lib/blog-score";
import { BLOG_TEMPLATES } from "@/lib/blog-templates";
import {
  ensureMotifDirectives,
  getBrandKit,
  motifHue,
  motifSummaryLabel,
  parseMotifs,
  resolveMotifs,
} from "@/lib/motifs";
import {
  IMAGE_ROLES,
  ROLE_LABELS,
  dimensionVerdict,
  getImageBriefs,
  loadAssetGate,
  specFor,
} from "@/lib/blog-images";
import { applySlugConvention, parseSlugRules, slugMatchesConvention } from "@/lib/seo-plugins";
import { selectSmeProfile } from "@/lib/sme";
import { loadEditorialContext } from "@/lib/blog-slop";
import { renderForPublish } from "@/lib/blog-render";
import { PROFILE_LABELS, isRenderProfile, parseRenderRules, reportSummary } from "@/lib/design-render";
import {
  assignReviewerAction,
  deleteBlogCommentAction,
  resolveBlogCommentAction,
} from "@/app/actions/blog-review";
import {
  applySlugConventionAction,
  generatePublisherNotesAction,
  suggestExternalLinkAction,
} from "@/app/actions/blog-publish-prep";
import {
  approveBlogImageAction,
  attachBlogImageAction,
  placeBlogImageAction,
  deleteBlogImageAction,
  generateBlogImageAction,
  generateImageBriefsAction,
  remeasureBlogImageAction,
  saveImageAltAction,
} from "@/app/actions/blog-images";
import { inheritedModelNote, modelChoices, resolveUsableModel } from "@/lib/llm";
import { ModelOptions, ModelChoiceNote } from "@/components/ModelOptions";
import {
  applyTitleAction,
  generateAltTextAction,
  generateMetaAction,
  generateOutlineAction,
  generateTitlesAction,
  regenerateSectionAction,
  saveOutlineAction,
} from "@/app/actions/blog-craft";
import {
  addFaqSectionAction,
  addKeyTakeawaysAction,
} from "@/app/actions/blog-optimize";
import { FindingCards } from "@/components/FindingCards";
import { askedFor } from "@/lib/ask-expert-data";
import { LookOnWebsite, SeenOnWebsite, SendToWebsite } from "@/components/SendToWebsite";
import { byHand, daySet } from "@/lib/web-handoff";
import { handoffsFor } from "@/lib/web-handoff-data";
import { seenFor } from "@/lib/seen-live-run";
import { getPublicUrl } from "@/lib/public-url";
import { getSearchProvider } from "@/lib/search";
import { SubmitButton } from "@/components/SubmitButton";
import { UseInPostButton } from "@/components/UseInPostButton";
import { brandedShortForPost } from "@/lib/video-to-post";
import { BlogBodyEditor } from "@/components/BlogBodyEditor";
import { anchorPresent, mentionHandles, mentionSegments } from "@/lib/comment-anchors";
import { stripExecutableHtml } from "@/lib/html-safety";
import { displayTimeZone } from "@/lib/display-zone";
import { NotesCard } from "./NotesCard";
import { AnchoredCommentForm, CommentableText } from "./CommentAnchors";
import {
  addCitationAction,
  advanceBlogStatusAction,
  clearGateOverrideAction,
  deleteBlogPostAction,
  deleteCitationAction,
  generateBlogDraftAction,
  overrideGateAction,
  restoreBlogVersionAction,
  scheduleBlogPostAction,
  updateBlogPostAction,
  verifyCitationAction,
} from "@/app/actions/blog";
import { askGoogleIndexAction, checkLiveSocialTagsAction, publishToWordPressAction, pushSeoMetaAction } from "@/app/actions/blog-wp";
import { readIndexStatus } from "@/lib/analytics/url-inspection";
import { gscConfigured } from "@/lib/analytics/gsc";
import { indexAdvice, isIndexed, sentReport } from "@/lib/get-found";
import type { LiveHead } from "@/lib/live-head";
import { markPublishedManuallyAction } from "@/app/actions/blog-export";
import { AddLiveLink } from "@/components/AddLiveLink";
import { shareArticleNowAction, skipArticleShareAction, unskipArticleShareAction } from "@/app/actions/article-share";
import { shareStateFor } from "@/lib/social/article-share";
import { SHARE_LABEL, canMarkPosted, canPost, shareNote, shareState, type ShareState } from "@/lib/social/variant-share";
import { variantShares } from "@/lib/social/variant-share-data";
import { ARTICLE_SHARE_KEY, AUTO_SHARE_WINDOW_DAYS, parseShareMode, shareModeLabel } from "@/lib/social/article-share-options";
import { getSetting as readSetting } from "@/lib/settings";
import { PUBLISH_HOURS_KEY, hoursLabel, publishHours } from "@/lib/publish-hours";
import { getModes } from "@/lib/governance";
import { daysAgo } from "@/lib/request-time";
import {
  deleteSocialVariantAction,
  generateSocialVariantsAction,
  setSocialVariantStatusAction,
  postSocialVariantAction,
} from "@/app/actions/blog-social";
import { createVideoPackageAction } from "@/app/actions/videos";
import { renderBrandedShortAction, deleteBrandedShortAction } from "@/app/actions/branded-video";
import { brandedShortReadiness } from "@/lib/branded-video";
import { HelpTip } from "@/components/HelpTip";
import { resolveImageProviderName } from "@/lib/images";
import { BLOG_EDITOR_TIPS, IMAGE_TIPS } from "@/lib/help-tips";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { actorRecordedFrom, versionActor } from "@/lib/version-actor";
import { SearchSocialPreview } from "./SearchSocialPreview";
import { ArticlePerformance } from "./ArticlePerformance";
import { InternalLinks } from "./InternalLinks";
import { ReadabilityCoach } from "./ReadabilityCoach";
import { FixLink, SaveBar } from "./ArticleControls";
import { elsewhereOr404 } from "@/lib/record-elsewhere";
import { ArticleClientApproval } from "@/components/ArticleClientApproval";
import {
  GROUPS, STEP_HUE, articleHref, editorButtons, failingIn, failingRequired, gateLine, goingGroup, groupForCheck, heldNotice,
  hasLivePage, openFromAddress, overrideCovers, passLine, picturesGroup, publishDayName, resultsGroup, reviewGroup, searchGroup, shareGroup, stateHue,
  trail, voiceGroup, wordsIn, writingGroup, type GroupKey, type GroupState, type PictureState,
} from "@/lib/articles-view";

// One article (Spark port, slice 1; the review-state machine; publishing is an ADMIN act). Since 2026-12-09 (the
// "Article" mock-up, the owner's "Build Articles") ONE page instead of six tabs: the head (the title, the four steps,
// the buttons that move it — `editorButtons`, under the old header's exact conditions — and the page's ONE Save),
// the held notice when a required check stops it (`heldNotice`: the check in words, Fix it, and an admin's override),
// the text first with its Improve menu, Versions, Regenerate and Delete under it, and beside it Before it goes out
// (the checks, each failing one with Fix → the group where it is fixed) over eight folded groups — Search, Share
// cards, Pictures, Writing, Voice, Going out, Review, Results — one open at a time. Every field kept its name; the
// settings beside the text join its form (`form="article-form"`), so one Save writes everything, as before. The view
// is the address: `open` names the group or fold (the old `?tab=` addresses open what they became — `openFromAddress`).
// The heavy parts load only when their place is opened by address: internal links, the site preview, results by day,
// the refresh's comparison with the live post, and the text to quote in a comment. Words and rules are pure in
// `lib/articles-view.ts` (`npm run eval:articles`).

function parseCsvJson(json: string): string[] {
  try {
    const raw = JSON.parse(json);
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}

/** The form every field on the page belongs to — the text's, with the settings beside it joined by `form=`. */
/** A Social variant's chip: green only when it is out. */
const SHARE_STYLE: Record<ShareState, { background: string; color: string }> = {
  draft: { background: "var(--panel)", color: "var(--mute)" },
  approved: { background: "var(--blue-soft)", color: "var(--blue-on)" },
  scheduled: { background: "var(--blue-soft)", color: "var(--blue-on)" },
  sending: { background: "var(--blue-soft)", color: "var(--blue-on)" },
  unknown: { background: "var(--amber-soft)", color: "var(--amber-on)" },
  failed: { background: "var(--rose-soft)", color: "var(--rose-on)" },
  posted: { background: "var(--green-soft)", color: "var(--green-on)" },
};
const FORM = "article-form";
const lab = "text-xs flex flex-col gap-1";
const inp = "w-full text-xs";

export default async function BlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ open?: string; tab?: string; social_ok?: string; social_err?: string; pv?: string; notes?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const open = openFromAddress(sp);
  const groupOpen = (GROUPS.some((g) => g.key === open) ? open : null) as GroupKey | null;
  const { workspace, membership } = await requireMembership();
  const post = await db.blogPost.findFirst({
    where: { id, workspaceId: workspace.id },
    include: {
      citations: { orderBy: { createdAt: "asc" } },
      comments: { orderBy: { createdAt: "asc" } },
      images: true,
      variants: { orderBy: { platform: "asc" } },
      topic: { select: { name: true } },
      _count: { select: { socialIdeas: true } },
      versions: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  // An id from another of this person's workspaces (a tab reloaded after a
  // switch elsewhere, an email, an old link) goes to the notice that offers the
  // switch, instead of a bare "not found" (2026-11-19). Anything else is a 404.
  if (!post) return elsewhereOr404(`/blog/${id}${open ? `?open=${open}` : ""}`);
  const wpConn = await db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id } });
  // Publish times are typed and shown in the posting timezone — the zone the
  // schedule action reads them in (ART-04). The server's own clock is UTC.
  const tz = await getPostingTimeZone(workspace.id);

  // Branded shorts (HyperFrames) — how a render would run + this post's renders.
  const [brandedReadiness, brandedShorts] = await Promise.all([
    brandedShortReadiness(workspace.id),
    db.brandedShort.findMany({
      where: { workspaceId: workspace.id, blogPostId: id },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
  ]);

  const imageProviderName = await resolveImageProviderName(workspace.id);
  // Where each Social variant stands, read from the social post it became (lib/social/variant-share.ts).
  const shares = await variantShares(workspace.id, post.publishedUrl, post.variants);

  const editor = canEdit(membership.role);
  const admin = canAdmin(membership.role);
  // Article Social Share (2026-11-23): what became of this article's share, and the workspace's dial.
  // Shown when it's live with a link (what became of the share), and while it waits to go live (skip it in advance).
  const shareLive = post.status === "published" && Boolean(post.publishedUrl);
  const shareSoon = post.status === "final_approval" || post.status === "publishing";
  const [share, shareMode, modes, publishDayRaw, publishHoursRaw] = await Promise.all([
    shareLive || shareSoon ? shareStateFor(workspace.id, post.id).catch(() => null) : Promise.resolve(null),
    readSetting(ARTICLE_SHARE_KEY, workspace.id).catch(() => "").then(parseShareMode),
    getModes(workspace.id),
    readSetting("autopilot:publish_day", workspace.id).catch(() => ""),
    readSetting(PUBLISH_HOURS_KEY, workspace.id).catch(() => ""),
  ]);
  // The publishing hours (roadmap step 3a), in words, or null for any time of day.
  const hoursWords = ((h) => (h ? hoursLabel(h) : null))(publishHours(publishHoursRaw, publishDayName(publishDayRaw) != null));
  const shareInWindow = post.publishedAt != null && post.publishedAt.getTime() >= daysAgo(AUTO_SHARE_WINDOW_DAYS).getTime();
  // A refresh of an article published by hand goes out by hand, even with a
  // website connected — WordPress would make it a second article.
  const handRefresh = post.refreshStartedAt != null && post.wpPostId == null;
  const unverified = post.citations.filter((c) => !c.verified).length;
  // FR-8: the asset gate rides in the same checks list the publish flow uses.
  const [assets, brand, briefs, editorial] = await Promise.all([
    loadAssetGate(workspace.id, post.id),
    getBrandKit(workspace.id),
    getImageBriefs(post.id),
    loadEditorialContext(workspace.id, post),
  ]);
  const { overlapChecks } = await import("@/lib/blog-overlap");
  // Advisory, never part of the gate (E-ART-13): another article on the same keyword or slug.
  const checks = [...runBlogChecks(post, unverified, assets, editorial), ...(await overlapChecks(post))];
  // Passing only because an admin's override covers this exact body (ART-09):
  // the page must say so rather than "every check passes" beside red ✕s — and
  // what no override covers (`cantOverride`) still stops it publishing.
  const failing = failingRequired(checks);
  const brandWhy = articleReason(post, editorial.brandRules);
  const failingCount = failing.length;
  const overridden = overrideHolds(post) && failingCount > 0;
  const cantOverride = publishStops(checks, true, post.body);
  // Whether anything stops it publishing today — a date on this page is then never a promise.
  const stopped = post.status === "final_approval" && stopsPublishing(post, checks).length > 0;
  const gate = gateLine({ failing: failingCount, overridden, cant: cantOverride });
  const score = contentScore(post, checks);
  const [titlesSetting, linksSetting, findings, searchInfo] = await Promise.all([
    db.setting.findUnique({ where: { key: `blog:titles:${post.id}` } }),
    db.setting.findUnique({ where: { key: `blog:links:${post.id}` } }),
    // Improve → "Address these": the article's finding cards (all states —
    // the component folds resolved ones away).
    db.blogFinding.findMany({ where: { postId: post.id }, orderBy: { createdAt: "asc" } }),
    getSearchProvider(workspace.id),
  ]);
  let titleVariants: string[] = [];
  try { titleVariants = titlesSetting ? (JSON.parse(titlesSetting.value) as string[]) : []; } catch { titleVariants = []; }
  let linkSuggestions: Array<{ url: string; anchorText: string }> = [];
  try { linkSuggestions = linksSetting ? JSON.parse(linksSetting.value) : []; } catch { linkSuggestions = []; }
  let outline: Array<{ heading: string; points: string[] }> = [];
  try { outline = post.outline ? JSON.parse(post.outline) : []; } catch { outline = []; }
  let secondaryKw: string[] = [];
  try { secondaryKw = JSON.parse(post.secondaryKeywords) as string[]; } catch { secondaryKw = []; }
  // FR-7 publish prep: slug convention, external sources, last publish report.
  const slugRules = parseSlugRules(wpConn?.slugRules);
  const conventionalSlug = applySlugConvention(post.slug || post.metaTitle || post.title, slugRules);
  const slugOk = slugMatchesConvention(post.slug, slugRules);
  const externalSetting = await db.setting.findUnique({ where: { key: `blog:external:${post.id}` } });
  let externalLinks: { real: boolean; results: Array<{ title: string; url: string; snippet: string }> } = {
    real: false,
    results: [],
  };
  try {
    if (externalSetting) externalLinks = JSON.parse(externalSetting.value);
  } catch {
    externalLinks = { real: false, results: [] };
  }
  let publishReport: {
    status: string;
    draftLink?: string;
    seo: Array<{ key: string; accepted: boolean; stored: string | null }>;
    seoUnverified: boolean;
    seoTook?: boolean;
    seoError?: string | null;
    featuredUploadFailed: boolean;
    featuredUploadError?: string | null;
    categories: { missed: string[] };
    tags: { missed: string[] };
    ogImageUrl?: string | null;
    ogUploadError?: string | null;
    liveHead?: LiveHead | null;
  } | null = null;
  try {
    publishReport = post.publishReport ? JSON.parse(post.publishReport) : null;
  } catch {
    publishReport = null;
  }
  // ⚠ Not every report says what was sent: see `sentReport`.
  const sent = sentReport(publishReport);
  // FR-18: what publishing will actually send, mapped to the site's design system.
  const renderProfile = isRenderProfile(brand.renderProfile) ? brand.renderProfile : "html";
  const renderPreview = editor && post.body && open === "improve"
    ? renderForPublish(post.body, {
        headingSpec: brand.headingSpec,
        footerCredit: brand.footerCredit,
        renderProfile,
        renderRules: parseRenderRules(brand.renderRules),
      })
    : null;
  const categories = parseCsvJson(post.categories);
  const tags = parseCsvJson(post.tags);
  // FR-10 review: who can be assigned, and who wrote each comment.
  const members = await db.membership.findMany({
    where: { workspaceId: workspace.id, status: "active" },
    select: { userId: true, user: { select: { name: true, email: true } } },
    orderBy: { userId: "asc" },
  });
  const memberName = new Map(members.map((m) => [m.userId, m.user.name ?? m.user.email ?? m.userId]));
  const commentAuthor = (authorId: string | null) => (authorId ? (memberName.get(authorId) ?? "someone") : "system");
  const actorSince = post.versions.length ? await actorRecordedFrom() : null;
  // Search and social previews (E-ART-06): the site the result points at, the
  // text Google would pick with no description, and the card image — the
  // approved OG image, else the approved featured one (as the export does).
  const previewSite = wpConn?.baseUrl ?? (post.publishedUrl ? (() => { try { return new URL(post.publishedUrl!).origin; } catch { return null; } })() : null);
  const previewExcerpt = (post.body ?? "").replace(/<h[1-6][\s\S]*?<\/h[1-6]>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, 320);
  const approvedImages = post.images.filter((i) => i.status === "approved");
  const previewImage = approvedImages.find((i) => i.role === "og") ?? approvedImages.find((i) => i.role === "featured") ?? null;
  const previewInitial = { title: post.title, slug: post.slug ?? "", metaTitle: post.metaTitle ?? "", metaDescription: post.metaDescription ?? "", ogTitle: post.ogTitle ?? "", ogDescription: post.ogDescription ?? "" };
  const previewCard = previewImage ? { url: previewImage.url, width: previewImage.width, height: previewImage.height, role: previewImage.role } : null;
  const openComments = post.comments.filter((c) => !c.resolved).length;
  // E-ART-17: the frame's width, and WordPress's own preview of a draft hand-off
  // (until the article goes live, when the draft link is history).
  const pvPhone = sp.pv === "phone";
  const wpDraftPreview = (() => {
    if (!publishReport?.draftLink || post.status === "published") return null;
    try {
      const u = new URL(publishReport.draftLink);
      if (!/^https?:$/.test(u.protocol)) return null;
      u.searchParams.set("preview", "true");
      return u.toString();
    } catch {
      return null;
    }
  })();
  // E-ART-15: the article's text to quote from (no scripts) — only with Review opened by address, since it is the
  // whole article a second time —, the open comments' passages still in it, and who can be @mentioned.
  // What the check of the fresh draft took out (lib/draft-claims.ts), until the article is drafted again.
  const drafted = open === "review" ? await db.auditLog.findFirst({ where: { workspaceId: workspace.id, action: "blog.draft_generated", entityId: post.id }, orderBy: { createdAt: "desc" }, select: { meta: true } }) : null;
  const takenOut = takenOutOf(drafted?.meta);
  const [brokenOff] = await brokenDescriptions(workspace.id, post.id);
  const unsourced = open === "review" ? (await unsourcedArticles(workspace.id, post.id))[0] : undefined;
  const commentHtml = open === "review" && post.body ? stripExecutableHtml(post.body) : null;
  const commentMarks = post.comments.filter((c) => !c.resolved && c.anchor && anchorPresent(post.body, c.anchor)).map((c) => ({ id: c.id, text: c.anchor! }));
  const mentionHandlesById = new Map(members.map((m) => [m.userId, mentionHandles({ userId: m.userId, name: m.user.name, email: m.user.email })]));
  const mentionOptions = members
    .filter((m) => m.userId !== membership.userId)
    .map((m) => {
      const handles = mentionHandlesById.get(m.userId) ?? [];
      return { userId: m.userId, label: m.user.name ? `${m.user.name}${m.user.email ? ` · ${m.user.email}` : ""}` : (m.user.email ?? m.userId), insert: handles[0] ?? m.userId, handles };
    })
    .filter((m) => m.handles.length > 0);
  // E-SHL-09: comment times in the reader's own zone (schedules on this page keep the posting zone).
  const readTz = await displayTimeZone(workspace.id);
  // Get found, part B (2026-12-19): whether Google has indexed it, as last asked (weekly, or "Ask Google again").
  const [indexRead, gscOn] = post.publishedUrl
    ? await Promise.all([
      readIndexStatus(workspace.id).then((s) => s?.pages[post.id] ?? null).catch(() => null),
      gscConfigured(workspace.id).catch(() => false),
    ])
    : [null, false];
  // E-ART-18: what the editor's toolbar can insert — this article's images and
  // the workspace's media, and the site's own live articles to link to.
  const [mediaItems, liveArticles] = editor
    ? await Promise.all([
        db.mediaItem.findMany({ where: { workspaceId: workspace.id, OR: [{ contentType: { startsWith: "image/" } }, { contentType: null }] }, orderBy: { createdAt: "desc" }, take: 24, select: { key: true, name: true, description: true } }),
        db.blogPost.findMany({ where: { workspaceId: workspace.id, status: "published", publishedUrl: { not: null }, id: { not: post.id } }, orderBy: { publishedAt: "desc" }, take: 200, select: { title: true, publishedUrl: true } }),
      ])
    : [[], []];
  const { storage } = await import("@/lib/storage");
  const editorExtras = {
    media: [
      ...post.images.filter((i) => i.url).map((i) => ({ url: i.url, alt: i.altText ?? null, label: i.role === "og" ? "OG image" : i.role === "featured" ? "Featured image" : i.role })),
      ...mediaItems.map((m) => ({ url: storage.url(m.key), alt: m.description ?? null, label: m.name })),
    ],
    links: liveArticles.map((a) => ({ title: a.title, url: a.publishedUrl! })),
  };
  const commentPolicy = { block: (await db.brandKit.findUnique({ where: { workspaceId: workspace.id }, select: { blockOnOpenComments: true } }))?.blockOnOpenComments ?? false };

  const [modelChoiceList, inheritedModel, postModelRuns] = await Promise.all([
    modelChoices(workspace.id),
    inheritedModelNote(workspace.id),
    resolveUsableModel(post.model ?? "", workspace.id),
  ]);
  // FR-3: the expert roster, plus who would be auto-matched if none is pinned.
  const [experts, matchedSme, topics] = await Promise.all([
    // Only real experts can be spoken as — never an audience persona (E-IDE-14).
    db.smeProfile.findMany({
      where: { workspaceId: workspace.id, status: "active", kind: "expert" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
    selectSmeProfile(workspace.id, post),
    db.topic.findMany({
      where: { workspaceId: workspace.id, status: "active" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const postMotifs = parseMotifs(post.motifs);
  const [directives, effectiveMotifs] = await Promise.all([
    ensureMotifDirectives(workspace.id),
    resolveMotifs(workspace.id, post),
  ]);

  // The head, the held notice and the groups' one-line summaries.
  const handoff = !wpConn || handRefresh ? (await handoffsFor(workspace.id, [post.id])).get(post.id) ?? null : null;
  const seen = (!wpConn || handRefresh) && !handoff?.live ? (await seenFor(workspace.id, [post])).get(post.id) ?? null : null;
  const buttons = editorButtons({ status: post.status, editor, admin, site: !!wpConn, handRefresh });
  const held = heldNotice({ status: post.status, checks, cant: cantOverride, overridden: overrideHolds(post), admin });
  const pictureState = (role: string): PictureState => {
    const img = post.images.find((i) => i.role === role);
    return !img ? "missing" : img.status === "approved" ? "approved" : "pending";
  };
  const featuredSpec = specFor("featured", brand);
  const ogSpec = specFor("og", brand);
  const hand = byHand({ site: !!wpConn, refreshStartedAt: post.refreshStartedAt, wpPostId: post.wpPostId });
  const lost = !post.scheduledAt && (post.status === "final_approval" || post.status === "draft_review") ? await lostDay(workspace.id, post.id) : null;
  const groups: Record<GroupKey, GroupState> = {
    search: searchGroup({ slug: post.slug, metaTitle: post.metaTitle, failing: failingIn(checks, "search"), brokenOff: !!brokenOff }),
    share: shareGroup({ ogTitle: post.ogTitle, ogDescription: post.ogDescription }),
    pictures: picturesGroup({ featured: pictureState("featured"), og: pictureState("og"), featuredSize: `${featuredSpec.width}×${featuredSpec.height}`, ogSize: `${ogSpec.width}×${ogSpec.height}`, failing: failingIn(checks, "pictures") }),
    writing: writingGroup({ topic: post.topic?.name ?? null, template: BLOG_TEMPLATES.find((t) => t.key === post.templateKey)?.name ?? null, model: post.model }),
    voice: voiceGroup({ own: postMotifs.length ? motifSummaryLabel(postMotifs) : null, inherited: effectiveMotifs.length ? motifSummaryLabel(effectiveMotifs) : null }),
    going: goingGroup({ status: post.status, mode: modes.publishing, day: publishDayName(publishDayRaw), site: !!wpConn, scheduled: post.scheduledAt ? formatInZone(post.scheduledAt, tz) : null, sharing: shareMode !== "off" && share?.state !== "skipped", liveUrl: post.publishedUrl, held: stopped, hours: hoursWords, hand, lost: lost ? formatInZone(lost, tz) : null }),
    review: reviewGroup({ reviewer: post.reviewerId ? (memberName.get(post.reviewerId) ?? "a former member") : null, openComments, citations: post.citations.length, unverified, failing: failingIn(checks, "review") }),
    results: resultsGroup({ status: post.status, url: post.publishedUrl, publishedAt: post.publishedAt, tz }),
  };
  const words = wordsIn(post.body);
  const newsletter = readNewsletter(post.newsletter);
  const slides = readSlides(post.slides);
  const slidesPost = slides ? await postOfSlides(workspace.id, post) : null;
  const fromEmail = newsletter && post.publishedUrl ? (await wrongVisitsHere(workspace.id)) ?? emailSentence(await emailVisitsForPost(post.id, workspace.id)) : null;
  const emailColor = normHex(brand.primaryColor) ?? EMAIL_COLOR;
  // Download HTML in Going out at final approval, unless the head already offers it with the by-hand publish.
  const downloadInGoing = post.status === "final_approval" && !buttons.byHand;

  return (
    <main className="p-6 w-full">
      {/* The head: back, and the page's ONE Save — kept in sight while the text scrolls. */}
      <div className="sticky under-strip z-20 -mx-2 px-2 py-1.5 mb-2 flex flex-wrap items-center gap-2 rounded-lg" style={{ background: "var(--bg)" }} data-article-head>
        <Link href="/blog" className="inline-flex items-center gap-1 text-xs text-[var(--mute)] hover:text-[var(--ink)]">
          <ArrowLeft className="w-3.5 h-3.5" /> All articles
        </Link>
        <span className="flex-1" />
        {editor && <SaveBar formId={FORM} version={post.updatedAt.toISOString()} />}
      </div>

      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 mb-3">
        <h1 className="font-mono font-bold text-xl leading-tight m-0 flex-[1_1_22rem] min-w-0">{post.title}</h1>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <span className="flex flex-wrap items-center gap-1" aria-label="Where it is">
            {trail(post.status).map((t) => (
              <span
                key={t.step}
                aria-current={t.on ? "step" : undefined}
                className="text-2xs font-mono font-semibold px-2 py-0.5 rounded-full"
                style={t.on ? { background: `var(--${STEP_HUE[t.step]}-soft)`, color: `var(--${STEP_HUE[t.step]}-on)` } : { background: "var(--panel)", color: "var(--mute)" }}
              >
                {t.label}
              </span>
            ))}
          </span>
          {buttons.back && (
            <form action={advanceBlogStatusAction}>
              <input type="hidden" name="id" value={post.id} />
              <input type="hidden" name="dir" value="back" />
              <SubmitButton className="btn sm" pendingText="Moving…" title="Send it back a step"><ChevronLeft className="w-4 h-4" /> {buttons.back}</SubmitButton>
            </form>
          )}
          {/* No website: the app can't publish this itself, so the publish step is
              the hand-made one — the HTML file, then the live link (ART-12). The
              old button marked it published with no URL. */}
          {buttons.byHand && (
            <div className="flex items-center gap-1.5 flex-wrap" data-by-hand>
              <a href={`/blog/${post.id}/export`} className="btn sm" title={handRefresh ? "A self-contained HTML file of this revision — replace the live page with it" : "A self-contained HTML file of this article — add it to your site by hand"}>Download HTML</a>
              <form action={markPublishedManuallyAction} className="flex items-center gap-1.5">
                <input type="hidden" name="id" value={post.id} />
                <input type="hidden" name="back" value="editor" />
                <input name="url" type="url" required key={handoff?.live?.url ?? seen?.url ?? ""} defaultValue={handoff?.live?.url ?? seen?.url ?? (handRefresh ? post.publishedUrl ?? undefined : undefined)} placeholder="https://… live link" className="text-xs min-w-52" aria-label="Live URL" />
                <SubmitButton className="btn sm" pendingText="Recording…" title={handRefresh ? "Record that the live page now has this revision" : "Record this article as published at that link — social posts and analytics key off it"}>{handRefresh ? "Mark as refreshed" : "Mark as published"}</SubmitButton>
              </form>
            </div>
          )}
          {buttons.forward && (
            <form action={advanceBlogStatusAction}>
              <input type="hidden" name="id" value={post.id} />
              <SubmitButton className={buttons.forward.publish ? "btn sm primary" : "btn sm"} pendingText={buttons.forward.publish ? "Publishing…" : "Moving…"} title={buttons.forward.publish ? "Publish (admin approval)" : "Move it on a step — the checks decide whether it can"}>
                {buttons.forward.label} <ChevronRight className="w-4 h-4" />
              </SubmitButton>
            </form>
          )}
          {buttons.needsAdmin && <span className="text-xs text-[var(--mute)]">Publishing needs an admin</span>}
        </div>
      </div>

      {sp.social_ok && (
        <div className="card mb-4 flex items-center gap-2 text-sm" style={{ background: "var(--green-soft)", borderColor: "var(--green)" }}>
          <Check className="w-4 h-4" style={{ color: "var(--green-on)" }} /> {sp.social_ok === "1" ? "Posted to the connected account." : sp.social_ok}
        </div>
      )}
      {sp.social_err && (
        <div className="card mb-4 flex items-center gap-2 text-sm" style={{ background: "var(--rose-soft)", borderColor: "var(--rose)" }}>
          <CircleAlert className="w-4 h-4 shrink-0" style={{ color: "var(--rose-on)" }} /> {sp.social_err}
        </div>
      )}

      {post.translationNote && <TranslationNotice workspaceId={workspace.id} postId={post.id} />}

      {/* What holds it, in words, and where it is fixed. */}
      {held && (
        <div role="status" className="relative card mb-4 flex flex-wrap items-center gap-2 text-xs" style={{ borderColor: "var(--amber-on)", background: "var(--amber-soft)" }} data-held-notice>
          <span className="flex-[1_1_20rem]" style={{ color: "var(--amber-on)" }}>
            <strong>{held.line}</strong> {held.reason}.
          </span>
          {editor && <FixLink open={held.open} href={articleHref(post.id, held.open)} className="btn sm">Fix it</FixLink>}
          {held.override && (
            <details className="sm:relative" data-override>
              <summary className="btn sm cursor-pointer list-none">{held.override === "move" ? "Override and move it on…" : "Override the checks…"}</summary>
              <form action={overrideGateAction} className="absolute left-3 right-3 sm:left-auto sm:right-0 z-30 mt-1 p-3 card !shadow-lg flex flex-col gap-2 sm:w-72 text-xs">
                <input type="hidden" name="id" value={post.id} />
                <input type="hidden" name="back" value={articleHref(post.id)} />
                <p className="m-0 text-[var(--mute)]">
                  {held.overrideSays} It is recorded with your name, and an edit to the text ends it.
                </p>
                <label className={lab}>Why (kept on the record)<input name="reason" maxLength={300} className={inp} /></label>
                <SubmitButton className="btn sm" pendingText="Overriding…">{held.override === "move" ? "Override and move it on" : "Override the checks"}</SubmitButton>
              </form>
            </details>
          )}
        </div>
      )}

      {/* "Override and move it on", on the record — who, when, why, and whether it
          still covers the text (ART-09). */}
      {post.gateOverrideAt && (
        <div className="card mb-4 flex flex-wrap items-center gap-2 text-xs" style={{ borderColor: "var(--amber-on)" }} data-override-record>
          <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: "var(--amber-on)" }} />
          <span>
            <span className="font-semibold">Checks overridden</span> by {(post.gateOverrideById && memberName.get(post.gateOverrideById)) || "an admin"} on{" "}
            {formatInZone(post.gateOverrideAt, tz)}
            {post.gateOverrideReason ? <> — “{post.gateOverrideReason}”</> : null}.{" "}
            {overrideCovers({ holds: overrideHolds(post), failing: failingCount, cant: cantOverride })}
          </span>
          <span className="flex-1" />
          {admin && (
            <form action={clearGateOverrideAction}>
              <input type="hidden" name="id" value={post.id} />
              <SubmitButton className="btn sm" pendingText="Clearing…" title="Take the override back — at final approval an article that needed it goes back to review">Clear override</SubmitButton>
            </form>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_340px] @6xl:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
        {/* ── The text ─────────────────────────────────────────────────────────────────────────────── */}
        <section aria-label="The article" className="min-w-0 flex flex-col gap-4">
          <div className="card scroll-mt-24" id="text" data-article-text>
            {editor && (
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <details className="relative" data-improve-menu>
                  <summary className="btn sm cursor-pointer list-none inline-flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" aria-hidden /> Improve <ChevronDown className="w-3.5 h-3.5" aria-hidden /></summary>
                  <div className="absolute left-0 z-30 mt-1 p-1.5 card !shadow-lg flex flex-col w-72 text-xs" role="menu">
                    <ImproveItem action={generateOutlineAction} id={post.id} label={outline.length ? "Regenerate outline" : "Generate outline"} hint="Each section then has its own rewrite" pending="Outlining…" />
                    {post.body && <ImproveItem action={addFaqSectionAction} id={post.id} label="Add FAQ section" pending="Writing FAQ…" />}
                    {post.body && <ImproveItem action={addKeyTakeawaysAction} id={post.id} label="Add key takeaways" pending="Summarizing…" />}
                    <ImproveItem action={generateTitlesAction} id={post.id} label="A/B titles" hint="Titles written for clicks, to pick from" pending="Titling…" />
                    <ImproveItem action={generateMetaAction} id={post.id} label="Generate meta tags" pending="Writing meta…" />
                    <ImproveItem action={generateAltTextAction} id={post.id} label="Fix image alt text" pending="Describing…" />
                    <ImproveItem action={suggestExternalLinkAction} id={post.id} label="Suggest external source" hint="Candidates to link; you place the link" pending="Searching…" />
                    <ImproveItem action={generatePublisherNotesAction} id={post.id} label={post.publisherNotes ? "Refresh publisher notes" : "Generate publisher notes"} pending="Assembling…" />
                  </div>
                </details>
                <span className="text-2xs text-[var(--mute)]">Insert, the text&apos;s modes and its own tools are in the editor&apos;s bar below.</span>
              </div>
            )}
            <form data-keep={`article:${post.id}`} id={FORM} action={updateBlogPostAction} className="flex flex-col gap-3">
              <input type="hidden" name="id" value={post.id} />
              {/* Which group was open when Save was pressed (SaveBar fills it), so the save comes back with it open. */}
              <input type="hidden" name="open" defaultValue={groupOpen ?? ""} />
              <label className="text-sm">
                <span className="block text-xs text-[var(--mute)] mb-1">Title</span>
                <input key={`title:${post.title}`} name="title" defaultValue={post.title} required className="w-full font-semibold" disabled={!editor} />
              </label>
              <BlogBodyEditor postId={post.id} initialBody={post.body ?? ""} serverHash={bodyHash(post.body)} disabled={!editor} extras={editorExtras} />
            </form>
            <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
              <span className="text-[var(--mute)]" data-word-count>{words > 0 ? `${words.toLocaleString("en-GB")} word${words === 1 ? "" : "s"} · about ${Math.max(1, Math.round(words / 230))} min read` : "No text yet"}</span>
              <span className="flex-1" />
              {editor && !(post.status === "published" && post.wpPostId == null) && (
                <form action={generateBlogDraftAction}>
                  <input type="hidden" name="id" value={post.id} />
                  <SubmitButton className="btn sm">
                    <Sparkles className="w-3.5 h-3.5" /> {post.status === "published" ? "Revise the live article" : post.body ? "Regenerate draft" : "Generate draft"}
                  </SubmitButton>
                </form>
              )}
              {admin && (
                <form action={deleteBlogPostAction}>
                  <input type="hidden" name="id" value={post.id} />
                  <button className="btn sm" title="Delete the article"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
                </form>
              )}
            </div>
            {editor && (
              <p className="text-2xs text-[var(--mute)] mt-1.5 mb-0">
                {post.status === "published" && post.wpPostId == null
                  ? "Published outside the app — regenerating can't replace the live page, so it's off here. Edit by hand, or start a new article."
                  : post.status === "published"
                  ? "Revise rewrites from the live text; it goes back through review, and the live page stays as it is until the revision publishes in place."
                  : post.status === "final_approval"
                    ? "Regenerate overwrites the text and sends it back through review — its publish date doesn't carry over."
                    : "Regenerate rewrites the text from your voice, your audience and your notes, over what is here: save your edits first."}
              </p>
            )}

            {/* Version history */}
            {post.versions.length > 0 && (
              <details className="mt-3 border-t border-[var(--line)] pt-2" data-versions>
                <summary className="cursor-pointer select-none text-xs font-semibold">
                  Versions <span className="font-mono text-[var(--mute)]">({post.versions.length})</span>
                </summary>
                <p className="text-xs mt-2 mb-1">
                  <Link href={`/blog/${post.id}/versions`} className="underline" data-compare-link>Compare any two versions</Link>
                  <span className="text-[var(--mute)]"> — side by side, with the words that changed marked.</span>
                </p>
                <ul className="mt-2 flex flex-col gap-1 m-0 p-0 list-none">
                  {post.versions.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center gap-2 text-xs border-b border-[var(--line)] pb-1 last:border-0">
                      <span className="font-mono text-[var(--mute)] shrink-0">{formatZonedMoment(v.createdAt, tz)}</span>
                      <span className="font-semibold">{v.label}</span>
                      <span className="text-[var(--mute)] shrink-0" data-version-actor>· {versionActor(v, memberName, actorSince)}</span>
                      <span className="text-[var(--mute)] flex-1 min-w-24 truncate">
                        {(v.body ?? "").replace(/<[^>]+>/g, " ").trim().slice(0, 80) || "(empty)"}
                      </span>
                      <Link href={`/blog/${post.id}/versions?a=${v.id}&b=current`} className="btn sm" title="See what changed between this version and the current text — and restore from there">Compare</Link>
                      {editor && (
                        <form action={restoreBlogVersionAction}>
                          <input type="hidden" name="versionId" value={v.id} />
                          <button className="btn sm" title="Restore this version (current body is snapshotted first)">Restore</button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {editor && <NotesCard workspaceId={workspace.id} postId={post.id} title={post.title} body={post.body} status={post.status} asked={sp.notes === "1"} canWrite={!(post.status === "published" && post.wpPostId == null) && !post.protectedFromRewrite} />}

          {/* What Improve made: the outline, title ideas, sources to link, notes for the publisher. */}
          {outline.length > 0 && (
            <details className="card" data-outline>
              <summary className="cursor-pointer select-none text-sm font-semibold">
                Outline <span className="font-normal text-xs text-[var(--mute)]">{outline.length} section{outline.length === 1 ? "" : "s"} — drafts follow it exactly</span>
              </summary>
              <ul className="text-xs flex flex-col gap-1 my-2 p-0 list-none">
                {outline.map((s) => (
                  <li key={s.heading} className="flex items-start gap-2">
                    {editor && (
                      <form action={regenerateSectionAction} className="shrink-0">
                        <input type="hidden" name="id" value={post.id} />
                        <input type="hidden" name="heading" value={s.heading} />
                        <SubmitButton className="btn sm" pendingText="…" title="Rewrite just this section in the draft">↻</SubmitButton>
                      </form>
                    )}
                    <span><b>{s.heading}</b>{s.points.length ? <span className="text-[var(--mute)]"> — {s.points.join("; ")}</span> : null}</span>
                  </li>
                ))}
              </ul>
              {editor && (
                <details>
                  <summary className="text-xs text-[var(--mute)] cursor-pointer">Edit outline as JSON</summary>
                  <form data-keep={`outline:${post.id}`} action={saveOutlineAction} className="mt-1 flex flex-col gap-1">
                    <input type="hidden" name="id" value={post.id} />
                    <textarea name="outline" aria-label="Outline" rows={5} defaultValue={JSON.stringify(outline, null, 1)} className="w-full font-mono text-micro" />
                    <button className="btn sm self-start">Save outline</button>
                  </form>
                </details>
              )}
            </details>
          )}

          {titleVariants.length > 0 && (
            <details className="card" open data-title-ideas>
              <summary className="cursor-pointer select-none text-sm font-semibold">
                Title ideas <span className="font-normal text-xs text-[var(--mute)]">written for clicks</span>
              </summary>
              <ul className="text-xs flex flex-col gap-1 mt-2 mb-0 p-0 list-none">
                {titleVariants.map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    {editor && (
                      <form action={applyTitleAction} className="shrink-0">
                        <input type="hidden" name="id" value={post.id} />
                        <input type="hidden" name="title" value={t} />
                        <button className="btn sm">Use</button>
                      </form>
                    )}
                    <span className={t === post.title ? "font-semibold" : ""}>{t}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* The old Publish prep card was an editor's; its results stay so. */}
          {editor && externalLinks.results.length > 0 && (
            <details className="card" data-external-sources>
              <summary className="cursor-pointer select-none text-sm font-semibold">
                Sources you could link{" "}
                {!externalLinks.real && <span className="font-mono text-micro font-normal text-[var(--mute)]">mock results — add a search key</span>}
              </summary>
              <ul className="text-xs flex flex-col gap-1 mt-2 p-0 list-none">
                {externalLinks.results.map((r) => (
                  <li key={r.url} className="border-b border-[var(--line)] pb-1 last:border-0">
                    <a href={r.url} target="_blank" rel="noreferrer noopener" className="underline">{r.title}</a>
                    <span className="text-[var(--mute)]"> · {r.snippet.slice(0, 120)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-2xs text-[var(--mute)] mt-1 mb-0">Suggestions only — a link is an editorial endorsement, so place it yourself.</p>
            </details>
          )}

          {editor && post.publisherNotes && (
            <details className="card" data-publisher-notes>
              <summary className="cursor-pointer select-none text-sm font-semibold">Notes for the publisher</summary>
              <pre className="text-xs whitespace-pre-wrap font-sans mt-2 mb-0">{post.publisherNotes}</pre>
            </details>
          )}

          {/* Improve it: the findings, readability by section, internal links and what publishing sends. The heavy
              parts load when it is opened (it is the old Optimize tab's address, `?tab=optimize` too). */}
          {open === "improve" ? (
            <section id="improve" className="flex flex-col gap-0 scroll-mt-24" aria-labelledby="improve-head" data-improve>
              <div className="flex items-center gap-2">
                <h2 id="improve-head" className="text-sm font-semibold m-0 flex-1">Improve it</h2>
                <Link href={articleHref(post.id)} className="text-xs underline text-[var(--mute)]">Close</Link>
              </div>
              {post.body && (
                <div className="card mt-3">
                  <h2 className="text-sm font-semibold mb-2">Address these</h2>
                  <FindingCards postId={post.id} findings={findings} searchReal={searchInfo.real} canEdit={editor}
                    ask={{ title: post.title, asked: (await askedFor(workspace.id, [post.id])).get(post.id) ?? null, admin, origin: await getPublicUrl(), timeZone: tz }} />
                </div>
              )}
              {/* E-ART-11: each section against the target reading level, with what pulls it down. */}
              <ReadabilityCoach body={post.body} readingLevel={post.readingLevel} />
              {/* E-ART-12: links in and out, offers both ways, and the AI's suggestions. */}
              <InternalLinks workspaceId={workspace.id} post={{ id: post.id, publishedUrl: post.publishedUrl, focusKeyword: post.focusKeyword, body: post.body }} editor={editor} aiSuggestions={linkSuggestions} />
              {renderPreview && (
                <details className="card mt-4 text-xs">
                  <summary className="cursor-pointer font-semibold">
                    What publishing sends{" "}
                    <span className="font-mono text-micro text-[var(--mute)]">{PROFILE_LABELS[renderProfile]} · {reportSummary(renderPreview.report)}</span>
                  </summary>
                  <p className="text-2xs text-[var(--mute)] mt-1">After the design-system mapping and the heading spec. The stored draft stays clean HTML.</p>
                  <pre className="mt-1 p-2 rounded-lg overflow-x-auto text-micro leading-relaxed" style={{ background: "var(--panel)" }}>
                    {renderPreview.html.slice(0, 4000)}
                    {renderPreview.html.length > 4000 ? "\n…truncated" : ""}
                  </pre>
                </details>
              )}
            </section>
          ) : (
            <Link href={articleHref(post.id, "improve")} className="card lift !py-2.5 flex items-center gap-2 text-sm" data-improve-link>
              <span className="font-semibold">Improve it</span>
              <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">
                {findings.filter((f) => f.status === "open").length > 0 ? `${findings.filter((f) => f.status === "open").length} finding${findings.filter((f) => f.status === "open").length === 1 ? "" : "s"} to address · ` : ""}readability by section · internal links · what publishing sends
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--mute)]" aria-hidden />
            </Link>
          )}

          <LanguageVersions workspaceId={workspace.id} postId={post.id} editor={editor} />

          {post.body && (editor || newsletter) && (
            <NewsletterCard
              postId={post.id} stored={newsletter} article={{ title: post.title, body: post.body }} publishedUrl={post.retiredAt ? null : post.publishedUrl}
              noLink={post.retiredAt ? "This article was retired, so there is no page to link to and the email can't be copied." : post.status === "published" ? "This article is published, but Publisher has no address for it. An admin can add it under Going out; then you can copy the email." : "The article has no address yet, so the link would go nowhere. You can copy the email once the article is live."}
              revising={post.status !== "published" && !!post.publishedUrl}
              source={bodyHash(post.body)} visits={fromEmail} editor={editor} colors={{ bg: emailColor, ink: inkOn(emailColor) }}
            />
          )}

          {post.body && (editor || slides) && (
            <SlidesCard
              postId={post.id} stored={slides} article={{ title: post.title, body: post.body }} live={!!post.publishedUrl && !post.retiredAt}
              source={bodyHash(post.body)} editor={editor} made={slidesPost}
            />
          )}

          <VideoScriptCard workspaceId={workspace.id} postId={post.id} editor={editor} body={post.body} retired={!!post.retiredAt} />

          {/* E-ART-17: the article in a real page of the site, as readers will see it — loaded when opened. */}
          {open === "preview" ? (
            <section className="card scroll-mt-24" id="preview" data-site-preview-card="">
              <div className="flex items-center gap-2 flex-wrap">
                <MonitorSmartphone className="w-4 h-4" />
                <h2 className="text-sm font-semibold m-0">How it will look on the site</h2>
                {previewSite && <span className="font-mono text-micro text-[var(--mute)]">{previewSite.replace(/^https?:\/\//, "")}</span>}
                <span className="flex-1" />
                <Link href={articleHref(post.id)} className="text-xs underline text-[var(--mute)]">Close</Link>
              </div>
              <p className="text-xs text-[var(--mute)] mt-2">
                {previewSite
                  ? "This article — rendered exactly as publishing sends it — inside a real page of the site, borrowed from your newest live article there (or the home page), so the theme's fonts, widths and header show. Scripts don't run in the preview, so menus and sliders sit still; the bar at the top says which page the look came from."
                  : "No site is connected yet, so this is a plain readable page. Connect WordPress on the Website page to preview in your theme."}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs mt-2">
                <Link href={`/blog/${post.id}?open=preview&pv=desktop#preview`} className={`btn sm ${!pvPhone ? "primary" : ""}`} aria-current={!pvPhone ? "true" : undefined}>Desktop</Link>
                <Link href={`/blog/${post.id}?open=preview&pv=phone#preview`} className={`btn sm ${pvPhone ? "primary" : ""}`} aria-current={pvPhone ? "true" : undefined}>Phone</Link>
                <a href={`/api/blog-preview/${post.id}`} target="_blank" rel="noopener" className="underline">Open full size</a>
                {wpDraftPreview && (
                  <a href={wpDraftPreview} target="_blank" rel="noreferrer noopener" className="underline" data-wp-draft-preview="">
                    WordPress&apos;s own preview of the draft (sign in to WordPress to see it)
                  </a>
                )}
              </div>
              <div className="mt-2 flex justify-center rounded-lg overflow-hidden p-2" style={{ background: "var(--panel)" }}>
                <iframe
                  title="The article as it will look on the site"
                  src={`/api/blog-preview/${post.id}`}
                  sandbox="allow-same-origin"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  data-site-preview-frame={pvPhone ? "phone" : "desktop"}
                  className="block bg-white rounded"
                  style={{ width: pvPhone ? 390 : "100%", maxWidth: "100%", height: 760, border: 0 }}
                />
              </div>
            </section>
          ) : (
            <Link href={`${articleHref(post.id, "preview")}`} className="card lift !py-2.5 flex items-center gap-2 text-sm" data-site-preview-link>
              <MonitorSmartphone className="w-4 h-4" aria-hidden />
              <span className="font-semibold">How it will look on the site</span>
              <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">{previewSite ? `inside a real page of ${previewSite.replace(/^https?:\/\//, "")}, desktop or phone` : "a plain readable page until a site is connected"}</span>
              <ChevronRight className="w-4 h-4 text-[var(--mute)]" aria-hidden />
            </Link>
          )}
        </section>

        {/* ── Before it goes out, and the settings ─────────────────────────────────────────────────── */}
        <aside aria-label="Before it goes out, and its settings" className="min-w-0 flex flex-col gap-2">
          <section className="card !p-3.5" aria-labelledby="before-out" data-checks>
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <h2 id="before-out" className="text-sm font-semibold m-0 flex-1" title={BLOG_EDITOR_TIPS.gates}>Before it goes out</h2>
              <span className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full" style={failingCount ? { background: "var(--amber-soft)", color: "var(--amber-on)" } : { background: "var(--green-soft)", color: "var(--green-on)" }} data-pass-line>{passLine(checks)}</span>
              <span
                className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full"
                style={score.total >= 75 ? { background: "var(--green-soft)", color: "var(--green-on)" } : score.total >= 50 ? { background: "var(--amber-soft)", color: "var(--amber-on)" } : { background: "var(--rose-soft)", color: "var(--rose-on)" }}
                title={`${BLOG_EDITOR_TIPS.score}\n\n${score.parts.map((p) => `${p.label} ${p.score}/${p.max}${p.detail ? ` (${p.detail})` : ""}`).join(" · ")}`}
              >
                score {score.total}
              </span>
            </div>
            {failing.length > 0 && (
              <ul className="m-0 p-0 list-none flex flex-col gap-1 mb-2" data-failing-checks>
                {failing.map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-xs">
                    <X className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--rose-on)" }} />
                    <span className="flex-1 min-w-0">{c.label}{c.detail && c.id !== ARTICLE_CHECK_ID ? <span className="text-[var(--mute)]"> · {c.detail}</span> : null}</span>
                    {editor && <FixLink open={groupForCheck(c.id)} href={articleHref(post.id, groupForCheck(c.id))} className="btn sm">Fix</FixLink>}
                  </li>
                ))}
              </ul>
            )}
            {brandWhy && (
              <div className="mb-2" data-article-brand={brandWhy.breaks.length}>
                <BrandReason what="article" heading={brandWhy.heading} breaks={brandWhy.breaks} foot={`Change the words and Save; it is read again within a few minutes. Or an admin can override the checks for the text as it is.`} />
              </div>
            )}
            <p className="text-2xs m-0 mb-1.5 font-semibold" style={{ color: gate.warn ? "var(--amber-on)" : "var(--green-on)" }} data-gate-line>{gate.text}</p>
            <details data-all-checks>
              <summary className="cursor-pointer select-none text-2xs underline text-[var(--mute)]">Show all {checks.length} checks</summary>
              <ul className="mt-2 m-0 p-0 list-none flex flex-col gap-1">
                {checks.map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-2xs leading-snug" data-check={c.id}>
                    {c.pass ? (
                      <Check className="w-3 h-3 mt-0.5 shrink-0" style={{ color: "var(--green-on)" }} />
                    ) : c.required ? (
                      <X className="w-3 h-3 mt-0.5 shrink-0" style={{ color: "var(--rose-on)" }} />
                    ) : (
                      <CircleAlert className="w-3 h-3 mt-0.5 shrink-0" style={{ color: "var(--amber-on)" }} />
                    )}
                    <span style={c.pass ? { color: "var(--mute)" } : undefined}>
                      {c.label}
                      {c.detail ? <span className="text-[var(--mute)]"> · {c.detail}</span> : null}
                      {!c.required && <span className="text-[var(--mute)]"> (advisory)</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-1 text-micro font-mono">
                {score.parts.map((p) => (
                  <span key={p.label} className="px-1.5 py-0.5 rounded-full" style={{ background: "var(--panel)", color: "var(--mute)" }} title={p.detail}>
                    {p.label} {p.score}/{p.max}
                  </span>
                ))}
                <span className="px-1.5 py-0.5 text-[var(--mute)]">not SERP-comparative — needs a search-data provider</span>
              </div>
            </details>
          </section>

          {/* ── Search ── */}
          <Group k="search" title="Search" g={groups.search} open={groupOpen === "search"}>
            <label className={lab}>
              Focus keyword
              <input name="focusKeyword" form={FORM} defaultValue={post.focusKeyword ?? ""} className={inp} disabled={!editor} />
              <span className="text-2xs text-[var(--mute)] font-normal">Several phrases? Separate them with commas: any one in the title or the meta title passes.</span>
            </label>
            <label className={lab}>
              Secondary keywords (comma-separated)
              <input name="secondaryKeywords" form={FORM} defaultValue={secondaryKw.join(", ")} placeholder="grant software, nonprofit tools" className={inp} disabled={!editor} />
            </label>
            <label className={lab}>
              URL slug
              {/* ⚠ Keyed on what is stored: a press that writes one (Generate meta tags, a title picked, Keep the whole sentences) must show here, or the next Save puts the old one back. */}
              <input key={`slug:${post.slug ?? ""}`} name="slug" form={FORM} defaultValue={post.slug ?? ""} placeholder="my-post-slug" className={`${inp} font-code`} disabled={!editor} />
            </label>
            {editor && (
              <div className="flex flex-wrap items-center gap-2 -mt-1">
                <form action={applySlugConventionAction}>
                  <input type="hidden" name="id" value={post.id} />
                  <SubmitButton className="btn sm" pendingText="Applying…">Apply slug rule{conventionalSlug ? ` → ${conventionalSlug}` : ""}</SubmitButton>
                </form>
                {!slugOk && post.slug && (
                  <span className="font-mono text-micro px-2 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>slug is off-convention</span>
                )}
              </div>
            )}
            <label className={lab}>
              <span>Meta title <span className="font-mono text-[var(--mute)]">({(post.metaTitle ?? "").length} of 60)</span></span>
              <input key={`metaTitle:${post.metaTitle ?? ""}`} name="metaTitle" form={FORM} defaultValue={post.metaTitle ?? ""} maxLength={60} className={inp} disabled={!editor} />
            </label>
            <label className={lab}>
              <span>Meta description <span className="font-mono text-[var(--mute)]">({(post.metaDescription ?? "").length} of 155)</span></span>
              <textarea key={`metaDescription:${post.metaDescription ?? ""}`} name="metaDescription" form={FORM} defaultValue={post.metaDescription ?? ""} maxLength={155} rows={3} className={inp} disabled={!editor} />
            </label>
            {brokenOff && <BrokenDescription of={brokenOff} editor={editor} />}
            {/* FR-7: canonical. */}
            <label className={lab}>
              Canonical URL
              <input name="canonicalUrl" form={FORM} type="url" defaultValue={post.canonicalUrl ?? ""} placeholder="Blank: the article's own address" className={`${inp} font-code`} disabled={!editor} />
            </label>
            {/* E-ART-06: the Google result, live as the fields are typed. */}
            <SearchSocialPreview key={JSON.stringify(previewInitial)} initial={previewInitial} site={previewSite} excerpt={previewExcerpt} ogImage={previewCard} formId={FORM} show="search" />
          </Group>

          {/* ── Share cards ── */}
          <Group k="share" title="Share cards" g={groups.share} open={groupOpen === "share"}>
            <label className={lab}>
              OG title
              <input name="ogTitle" form={FORM} defaultValue={post.ogTitle ?? ""} maxLength={95} placeholder="Blank: the meta title" className={inp} disabled={!editor} />
            </label>
            <label className={lab}>
              OG description
              <input name="ogDescription" form={FORM} defaultValue={post.ogDescription ?? ""} maxLength={200} placeholder="Blank: the meta description" className={inp} disabled={!editor} />
            </label>
            <SearchSocialPreview key={JSON.stringify(previewInitial)} initial={previewInitial} site={previewSite} excerpt={previewExcerpt} ogImage={previewCard} formId={FORM} show="social" />
          </Group>

          {/* ── Pictures (FR-8): featured + branded OG, at the workspace's dimensions ── */}
          <Group k="pictures" title="Pictures" g={groups.pictures} open={groupOpen === "pictures"}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-[var(--mute)] flex-1 flex items-center gap-1.5">
                {post.images.filter((i) => i.status === "approved").length}/2 ready
                {/* Only while the mock is resolving: with no provider the gate sits in front of an image that could
                    only ever be a stock photo — worth saying here, and worth NOT saying once a real provider is on. */}
                {imageProviderName === "mock" && <HelpTip text={IMAGE_TIPS.notWired} side="bottom" wide />}
              </span>
              {!brand.requireImagesToPublish && (
                <span className="font-mono text-micro px-2 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>gate off — advisory only</span>
              )}
              {editor && (
                <form action={generateImageBriefsAction}>
                  <input type="hidden" name="id" value={post.id} />
                  <SubmitButton className="btn sm" pendingText="Briefing…">
                    <Sparkles className="w-3.5 h-3.5" /> {briefs.featured || briefs.og ? "Regenerate briefs" : "Generate image briefs"}
                  </SubmitButton>
                </form>
              )}
            </div>
            {IMAGE_ROLES.map((role) => {
              const img = post.images.find((i) => i.role === role);
              const spec = specFor(role, brand);
              const brief = role === "featured" ? briefs.featured : briefs.og;
              const verdict = img ? dimensionVerdict(img, spec) : null;
              const hue = verdict?.state === "ok" ? "green" : verdict?.state === "mismatch" ? "rose" : "amber";
              return (
                <div key={role} className="rounded-xl border border-[var(--line)] p-3 flex flex-col gap-2" data-picture={role}>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold flex-1">{ROLE_LABELS[role]}</span>
                    <span className="font-mono text-micro text-[var(--mute)]">{spec.width}×{spec.height}</span>
                  </div>
                  {img ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt={img.altText ?? ""} className="w-full rounded-lg border border-[var(--line)] object-cover max-h-40" />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{verdict?.detail}</span>
                        <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--panel)", color: "var(--mute)" }}>{img.source}</span>
                        {img.status === "pending" && (
                          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>awaiting review</span>
                        )}
                        {img.branded && (
                          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--indigo-soft)", color: "var(--indigo-on)" }}>branded</span>
                        )}
                      </div>
                      {editor && (
                        <>
                          <form action={saveImageAltAction} className="flex flex-wrap items-end gap-2">
                            <input type="hidden" name="id" value={img.id} />
                            <label className="flex-1 min-w-32 text-sm">
                              <span className="block text-2xs text-[var(--mute)] mb-1">Alt text</span>
                              <input name="altText" defaultValue={img.altText ?? ""} placeholder="describe the image" className="w-full text-xs" />
                            </label>
                            {role === "featured" && (
                              <label className="flex items-center gap-1 text-2xs pb-1.5">
                                <input type="checkbox" name="branded" defaultChecked={img.branded} /> branded
                              </label>
                            )}
                            <SubmitButton className="btn sm">Save</SubmitButton>
                          </form>
                          <div className="flex flex-wrap items-center gap-2">
                            {img.status === "pending" && (
                              <form action={approveBlogImageAction}>
                                <input type="hidden" name="id" value={img.id} />
                                <SubmitButton className="btn sm" pendingText="Approving…"><ShieldCheck className="w-3.5 h-3.5" /> Approve</SubmitButton>
                              </form>
                            )}
                            <form action={remeasureBlogImageAction}>
                              <input type="hidden" name="id" value={img.id} />
                              <SubmitButton className="btn sm" pendingText="Measuring…">Re-measure</SubmitButton>
                            </form>
                            <form action={deleteBlogImageAction}>
                              <input type="hidden" name="id" value={img.id} />
                              <button className="btn sm" title="Remove image" aria-label="Remove image"><Trash2 className="w-3.5 h-3.5" /></button>
                            </form>
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-[var(--mute)] m-0">
                      Not attached.{" "}
                      {role === "og" ? "The OG image is the social and search preview — it is always branded." : "Sits at the top of the article."}
                    </p>
                  )}
                  {brief && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-[var(--mute)]">Image brief</summary>
                      <p className="mt-1 whitespace-pre-wrap">{brief}</p>
                    </details>
                  )}
                  {editor && (
                    <details className="text-xs border-t border-[var(--line)] pt-2" data-picture-replace={role}>
                      <summary className="cursor-pointer font-semibold">{img ? "Replace it" : "Add it"}</summary>
                      {/* E-ART-04: from the device or the Media library — cropped to the spec, the OG branded. */}
                      <form action={placeBlogImageAction} className="flex flex-col gap-2 pt-2" data-place-image={role}>
                        <input type="hidden" name="postId" value={post.id} />
                        <input type="hidden" name="role" value={role} />
                        <span className="text-2xs text-[var(--mute)]">
                          From your device or Media — cropped to {spec.width}×{spec.height} around the subject{role === "og" || brand.brandInBodyImages ? ", with your logo lockup" : ""}.
                        </span>
                        <input type="file" name="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/tiff" className="text-xs" aria-label={`Upload the ${ROLE_LABELS[role].toLowerCase()}`} />
                        {mediaItems.length > 0 && (
                          <select name="mediaKey" defaultValue="" className="text-xs" aria-label="Pick from Media">
                            <option value="">…or pick one from Media</option>
                            {mediaItems.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
                          </select>
                        )}
                        <input name="altText" placeholder="alt text — describe the picture" className="w-full text-xs" />
                        <div><SubmitButton className="btn sm" pendingText="Cropping…">Use this image</SubmitButton></div>
                      </form>
                      <form action={attachBlogImageAction} className="flex flex-col gap-2 border-t border-[var(--line)] pt-2 mt-2">
                        <input type="hidden" name="postId" value={post.id} />
                        <input type="hidden" name="role" value={role} />
                        <span className="text-2xs text-[var(--mute)]">Or from a web address:</span>
                        <input name="url" type="url" required placeholder="https://…/image.jpg" className="w-full font-code text-xs" />
                        <input name="altText" placeholder="alt text" className="w-full text-xs" />
                        <div className="flex flex-wrap items-center gap-2">
                          {role === "featured" && (
                            <label className="flex items-center gap-1 text-2xs">
                              <input type="checkbox" name="branded" defaultChecked={brand.brandInBodyImages} /> branded
                            </label>
                          )}
                          <SubmitButton className="btn sm" pendingText="Measuring…">{img ? "Replace" : "Attach"}</SubmitButton>
                        </div>
                      </form>
                    </details>
                  )}
                  {/* Its own form — the attach form requires a URL, which would block this button's submit. */}
                  {editor && brand.aiImagesEnabled && brief && (
                    <form action={generateBlogImageAction}>
                      <input type="hidden" name="postId" value={post.id} />
                      <input type="hidden" name="role" value={role} />
                      <SubmitButton className="btn sm" pendingText="Generating…"><Sparkles className="w-3.5 h-3.5" /> Generate with AI (needs review)</SubmitButton>
                    </form>
                  )}
                </div>
              );
            })}
            <p className="text-2xs text-[var(--mute)] m-0">Dimensions are measured from the file itself, not typed — a mismatch tells you exactly what to re-export or crop to.</p>
          </Group>

          {/* ── Writing ── */}
          <Group k="writing" title="Writing" g={groups.writing} open={groupOpen === "writing"}>
            <label className={lab}>
              Audience
              <input name="audience" form={FORM} defaultValue={post.audience ?? ""} placeholder="Who it is for" className={inp} disabled={!editor} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className={lab}>
                <span>Topic {topics.length === 0 && <Link href="/ideas/topics" className="underline">add topics</Link>}</span>
                <select key={`topicId:${post.topicId ?? ""}`} name="topicId" form={FORM} defaultValue={post.topicId ?? ""} className={inp} disabled={!editor}>
                  <option value="">none</option>
                  {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className={lab}>
                Word-count target
                <input name="wordCountTarget" form={FORM} type="number" min={100} defaultValue={post.wordCountTarget ?? ""} placeholder="900" className={`${inp} font-mono`} disabled={!editor} />
              </label>
              <label className={lab}>
                Template
                <select key={`templateKey:${post.templateKey ?? ""}`} name="templateKey" form={FORM} defaultValue={post.templateKey ?? ""} className={inp} disabled={!editor}>
                  <option value="">none</option>
                  {BLOG_TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                </select>
              </label>
              <label className={lab}>
                Reading level
                <select key={`readingLevel:${post.readingLevel ?? ""}`} name="readingLevel" form={FORM} defaultValue={post.readingLevel ?? ""} className={inp} disabled={!editor}>
                  <option value="">default</option>
                  {["simple", "standard", "advanced"].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className={lab}>
                Content tier
                <select key={`contentTier:${post.contentTier?.toString() ?? ""}`} name="contentTier" form={FORM} defaultValue={post.contentTier?.toString() ?? ""} className={inp} disabled={!editor}>
                  <option value="">unset</option>
                  {[1, 2, 3, 4].map((t) => <option key={t} value={t}>Tier {t}</option>)}
                </select>
              </label>
            </div>
            <label className={lab}>
              <span>Expert <span className="font-mono text-[var(--mute)]">{post.smeProfileId ? "" : matchedSme ? `(auto: ${matchedSme.name})` : "(none matched)"}</span></span>
              <select key={`smeProfileId:${post.smeProfileId ?? ""}`} name="smeProfileId" form={FORM} defaultValue={post.smeProfileId ?? ""} className={inp} disabled={!editor}>
                <option value="">the expert on this post&apos;s Topic</option>
                {experts.map((e) => <option key={e.id} value={e.id}>{e.name}{e.role ? ` — ${e.role}` : ""}</option>)}
              </select>
            </label>
            <label className={lab}>
              Model for this article
              <select key={`model:${post.model ?? ""}`} name="model" form={FORM} defaultValue={post.model ?? ""} className={`${inp} font-mono`} disabled={!editor}>
                <option value="">workspace default ({inheritedModel})</option>
                <ModelOptions choices={modelChoiceList} current={post.model} />
              </select>
              <ModelChoiceNote choices={modelChoiceList} current={post.model} runs={postModelRuns} />
            </label>
          </Group>

          {/* ── Voice (FR-2): single or weighted blend; blank = the workspace default ── */}
          <Group k="voice" title="Voice" g={groups.voice} open={groupOpen === "voice"}>
            <p className="text-2xs text-[var(--mute)] m-0">
              {postMotifs.length
                ? "The highest weight is dominant — it sets structure and voice; the rest colour the intro and CTA."
                : `Inheriting: ${effectiveMotifs.length ? motifSummaryLabel(effectiveMotifs) : "no workspace default set"}.`}{" "}
              <Link href="/blog/brand" className="underline">Edit the motifs</Link>
            </p>
            <div className="grid grid-cols-2 gap-2">
              {directives.map((d) => {
                const hue = motifHue(d.key);
                const weight = postMotifs.find((m) => m.key === d.key)?.weight;
                return (
                  <label key={d.key} className="text-sm" title={d.summary}>
                    <span className="block text-2xs font-mono font-semibold px-1.5 py-0.5 rounded-full mb-1 w-fit" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{d.label}</span>
                    <input name={`motif_${d.key}`} form={FORM} type="number" min={0} max={100} defaultValue={weight ?? ""} placeholder="0" className="w-full font-mono text-xs" disabled={!editor} />
                  </label>
                );
              })}
            </div>
            <p className="text-2xs text-[var(--mute)] m-0">Weights are relative and normalised to 100% on save (up to 3 motifs). Leave every field blank to inherit.</p>
          </Group>

          {/* ── Going out: the schedule, WordPress, the share, the video, the variants ── */}
          <Group k="going" title="Going out" g={groups.going} open={groupOpen === "going"}>
            {post.status !== "final_approval" && post.status !== "published" && post.status !== "publishing" && (
              <p className="text-xs text-[var(--mute)] m-0">
                {!wpConn
                  ? <>No website is connected: at final approval, Download HTML and add it to your site by hand, then record its live link. <Link href="/website" className="underline">Connect WordPress</Link> to publish directly.</>
                  : modes.publishing === "auto"
                    ? `At final approval it goes to ${wpConn.baseUrl.replace(/^https?:\/\//, "")} ${publishDayName(publishDayRaw) ? `on the next ${publishDayName(publishDayRaw)}` : "on the next cycle"}${hoursWords ? `, between ${hoursWords.replace(" to ", " and ")}` : ""} by itself. An admin can set a date instead, or publish now.`
                    : "At final approval an admin sets a date or presses Publish to WordPress."}
                {wpConn && " Dry run and Publish to WordPress open at final approval."}
              </p>
            )}

            {/* Scheduled publishing — setting a time at final approval IS the human
                approval; autopilot (assisted or auto) publishes when due. */}
            {post.status === "final_approval" && admin && (
              <div className="flex flex-wrap items-center gap-2 text-xs" data-schedule>
                <b>{hand ? "Its day:" : "Schedule:"}</b>
                {post.scheduledAt ? (
                  <span className="font-mono px-2 py-0.5 rounded-full" style={stopped ? { background: "var(--amber-soft)", color: "var(--amber-on)" } : { background: "var(--blue-soft)", color: "var(--blue-on)" }}>{stopped ? "held; set for " : hand ? "" : "publishes "}{formatInZone(post.scheduledAt, tz)} {tz}</span>
                ) : (
                  <span className="text-[var(--mute)]">{hand ? "none yet" : "not scheduled"}</span>
                )}
                <form action={scheduleBlogPostAction} className="flex flex-wrap items-center gap-2 basis-full">
                  <input type="hidden" name="id" value={post.id} />
                  <input type="datetime-local" name="scheduledAt" defaultValue={post.scheduledAt ? toZonedInput(post.scheduledAt, tz) : ""} className="text-xs font-mono" aria-label="Publish at" />
                  <span className="font-mono text-2xs text-[var(--mute)]">{tz}</span>
                  <button className="btn sm">Set</button>
                </form>
                {post.scheduledAt && (
                  <form action={scheduleBlogPostAction}>
                    <input type="hidden" name="id" value={post.id} />
                    <input type="hidden" name="scheduledAt" value="" />
                    <button className="btn sm">Clear</button>
                  </form>
                )}
                {hand && post.scheduledAt && <p className="basis-full text-[var(--mute)] m-0" data-schedule-hand>{daySet(true)}</p>}
              </div>
            )}

            {lost && (
              <div className="flex flex-wrap items-center gap-2 text-xs" data-lost-day>
                <span style={{ color: "var(--amber-on)" }}>{`It was set for ${formatInZone(lost, tz)}. A change to its text took that off${post.status === "final_approval" ? "." : ": once it is approved again, you can set it here again."}`}</span>
                {post.status === "final_approval" && admin && (
                  <form action={scheduleBlogPostAction}>
                    <input type="hidden" name="id" value={post.id} />
                    <input type="hidden" name="scheduledAt" value={toZonedInput(lost, tz)} />
                    <SubmitButton className="btn sm" pendingText="Setting…">Set that day again</SubmitButton>
                  </form>
                )}
              </div>
            )}

            {/* Ask a client (roadmap step 2a) — a link they answer without an account; the engine waits for it. */}
            {post.status === "final_approval" && admin && (
              <ArticleClientApproval workspaceId={workspace.id} postId={post.id} scheduled={!!post.scheduledAt} mode={modes.publishing} publishDayRaw={publishDayRaw} tz={tz} />
            )}

            {/* No website connected: whoever runs the site gets the article through a link (lib/web-handoff.ts). Kept while
                the article is changed again, so an address they already sent is still seen. */}
            {buttons.byHand && !stopped && (seen
              ? <SeenOnWebsite seen={seen} replaces={handRefresh} admin={admin} timeZone={tz} />
              : editor && !handoff?.live && <LookOnWebsite postId={post.id} />)}
            {(handoff ? post.status !== "published" : buttons.byHand && !stopped) && (
              <SendToWebsite postId={post.id} title={post.title} replaces={post.refreshStartedAt ? post.publishedUrl : null} handoff={handoff} scheduledAt={post.scheduledAt} admin={admin} origin={await getPublicUrl()} timeZone={tz} />
            )}

            {/* WordPress publish (FR-11) — from final approval onward */}
            {(post.status === "final_approval" || post.status === "published") && (
              <div className="flex flex-wrap items-center gap-2 text-xs border-t border-[var(--line)] pt-2" data-wordpress>
                <b>{wpConn ? "WordPress:" : "Live page:"}</b>
                {post.publishedUrl ? (
                  <>
                    <a href={post.publishedUrl} target="_blank" rel="noreferrer" className="underline text-[var(--blue-on)] break-all">{post.publishedUrl}</a>
                    {/* A refresh: the live post stays as it is until this revision
                        is published, which replaces it in place at the same URL. */}
                    {post.refreshStartedAt && (
                      <span className="basis-full text-[var(--mute)]">
                        {handRefresh
                          ? "Being refreshed — the live page stays as it is until you replace it with this revision (Download HTML) and mark it refreshed."
                          : "Being refreshed — the live version stays until this revision is published."}
                      </span>
                    )}
                    {admin && wpConn && !handRefresh && post.refreshStartedAt && post.status === "final_approval" && (
                      <form action={publishToWordPressAction}>
                        <input type="hidden" name="postId" value={post.id} />
                        <SubmitButton className="btn sm" pendingText="Publishing…">Publish the revision</SubmitButton>
                      </form>
                    )}
                    {/* E-ART-02: see what would change on the live post, and push it. */}
                    {wpConn && post.wpPostId != null && post.status === "published" && !post.refreshStartedAt && (
                      <Link href={`/blog/${post.id}/update`} className="btn sm" data-update-link="">Update on WordPress…</Link>
                    )}
                    {/* E-IDE-04: fold it into another article, or take it down, without a dead end. */}
                    {post.status === "published" && post.publishedUrl && (
                      <Link href={`/blog/${post.id}/retire`} className="btn sm" data-retire-link="">{post.retiredAt ? "Retired — see the checklist" : "Retire or merge…"}</Link>
                    )}
                    {admin && wpConn && post.wpPostId != null && (
                      <form action={pushSeoMetaAction}>
                        <input type="hidden" name="postId" value={post.id} />
                        <SubmitButton className="btn sm" pendingText="Pushing…">Re-push SEO meta</SubmitButton>
                      </form>
                    )}
                  </>
                ) : wpConn ? (
                  <>
                    <span className="font-mono px-2 py-0.5 rounded-full" style={wpConn.status === "connected" ? { background: "var(--green-soft)", color: "var(--green-on)" } : { background: "var(--rose-soft)", color: "var(--rose-on)" }}>{wpConn.status}</span>
                    {admin && (
                      <span className="basis-full flex flex-wrap items-center gap-2">
                        <form action={publishToWordPressAction}>
                          <input type="hidden" name="postId" value={post.id} />
                          <input type="hidden" name="dryRun" value="1" />
                          <SubmitButton className="btn sm" pendingText="Testing…">Dry run</SubmitButton>
                        </form>
                        <form action={publishToWordPressAction}>
                          <input type="hidden" name="postId" value={post.id} />
                          <SubmitButton className="btn sm" pendingText="Publishing…">Publish to WordPress</SubmitButton>
                        </form>
                        {post.wpPostId != null && (
                          // For posts already on the site: send the current SEO metadata to the plugin's fields (e.g.
                          // after switching the SEO plugin on the Website page). Reads back what the site stored.
                          <form action={pushSeoMetaAction}>
                            <input type="hidden" name="postId" value={post.id} />
                            <SubmitButton className="btn sm" pendingText="Pushing…">Re-push SEO meta</SubmitButton>
                          </form>
                        )}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[var(--mute)]">No site connected — <Link href="/website" className="underline">connect WordPress</Link> to publish directly.</span>
                )}
                {/* "Add live link" (2026-11-23): published, but Publisher has no web
                    address for it — so Add link can't offer it and analytics can't match it. */}
                {post.status === "published" && !post.publishedUrl && (
                  <div className="basis-full flex flex-col gap-1.5 pt-1" data-no-live-link>
                    <p className="text-xs text-[var(--mute)] m-0">
                      This article is published, but Publisher has no live link for it, so posts can&apos;t link to it and analytics can&apos;t match its page.
                      {admin ? " Paste the address of the page where it's live." : " An admin can add it here."}
                    </p>
                    {admin && <AddLiveLink postId={post.id} back="editor" />}
                  </div>
                )}
              </div>
            )}
            {downloadInGoing && (
              <p className="text-xs m-0">
                <a href={`/blog/${post.id}/export`} className="btn sm" title="A self-contained HTML file of this article — add it to any site by hand">Download HTML</a>
              </p>
            )}

            {share ? (
              // Article Social Share (2026-11-23): one post announcing the article, by the dial or by hand.
              <div className="text-xs flex flex-col gap-1.5 border-t border-[var(--line)] pt-2" data-article-share={share.state}>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xs font-semibold m-0">Share on social</h3>
                  <span className="text-[var(--mute)]">New articles: {shareModeLabel(shareMode).toLowerCase()} (<Link href="/setup/automation" className="underline">Settings → Automation</Link>)</span>
                </div>
                {share.state === "shared" ? (
                  <p className="m-0">
                    Shared as a social post — {
                      share.postStatus === "posted" ? "posted"
                      : share.postStatus === "publishing" ? "sending now"
                      : share.postStatus === "scheduled" && share.scheduledAt ? <>going out {formatInZone(share.scheduledAt, tz)} {tz}</>
                      : share.postStatus === "failed" || share.postStatus === "partial" ? "it didn't all go out"
                      : share.approval === "pending" ? "waiting for approval"
                      : share.postStatus ? "a draft waiting for someone to send it" : "the post was deleted"
                    }.{" "}
                    {share.socialPostId && <Link href={`/social/${share.socialPostId}`} className="underline">Open the post</Link>}
                  </p>
                ) : share.state === "writing" ? (
                  <p className="m-0 text-[var(--mute)]">The post sharing it is being written now — reload in a moment.</p>
                ) : !shareLive ? (
                  // Not live yet: what will happen when it is, and the chance to skip it.
                  <p className="m-0 text-[var(--mute)]">
                    {share.state === "skipped"
                      ? "It won't be shared when it goes live — someone chose to skip it."
                      : shareMode === "off"
                        ? "Sharing new articles is off, so it won't be shared when it goes live."
                        : `When it goes live, a post announcing it will be ${shareMode === "draft" ? "drafted for a person to send" : shareMode === "queue" ? "queued in the next free slot" : "posted within a few minutes"}.`}
                  </p>
                ) : share.state === "skipped" ? (
                  <p className="m-0 text-[var(--mute)]">Not shared: {share.reason ?? "skipped"}</p>
                ) : (
                  <p className="m-0 text-[var(--mute)]">
                    {shareMode === "off"
                      ? "Not shared. Sharing new articles is off, so this one is shared only if someone presses Share it now."
                      : shareInWindow
                        ? `Not shared. New articles are ${shareMode === "draft" ? "drafted for a person" : shareMode === "queue" ? "queued" : "posted"} as they go live; one that went live before that was turned on isn't — press Share it now to share this one.`
                        : `Not shared. It went live more than ${AUTO_SHARE_WINDOW_DAYS} days ago, so it isn't shared by itself.`}
                  </p>
                )}
                {editor && shareLive && (share.state === "none" || share.state === "skipped") && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <form action={shareArticleNowAction}>
                      <input type="hidden" name="id" value={post.id} />
                      <SubmitButton className="btn sm" pendingText="Writing the post…">Share it now</SubmitButton>
                    </form>
                    <span className="text-2xs text-[var(--mute)]">Share it now writes the post as a draft and opens it, so you read it before it goes out.</span>
                  </div>
                )}
                {editor && !shareLive && shareMode !== "off" && (share.state === "none" || share.state === "skipped") && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {share.state === "none" ? (
                      <form action={skipArticleShareAction}>
                        <input type="hidden" name="id" value={post.id} />
                        <SubmitButton className="btn sm" pendingText="Saving…">Don&apos;t share this one</SubmitButton>
                      </form>
                    ) : (
                      <form action={unskipArticleShareAction}>
                        <input type="hidden" name="id" value={post.id} />
                        <SubmitButton className="btn sm" pendingText="Saving…">Share it when it goes live</SubmitButton>
                      </form>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--mute)] m-0" data-share-later>
                On social, once it is live: {shareMode === "off" ? "sharing new articles is off" : `a post announcing it is ${shareMode === "draft" ? "drafted for a person to send" : shareMode === "queue" ? "queued in the next free slot" : "posted within a few minutes"}`} (<Link href="/setup/automation" className="underline">Settings → Automation</Link>). It can be skipped from final approval on.
              </p>
            )}

            <div className="grid grid-cols-1 gap-2 border-t border-[var(--line)] pt-2">
              <label className={lab}>
                WP categories (comma-separated)
                <input name="categories" form={FORM} defaultValue={categories.join(", ")} placeholder="connection default" className={inp} disabled={!editor} />
              </label>
              <label className={lab}>
                WP tags (comma-separated)
                <input name="tags" form={FORM} defaultValue={tags.join(", ")} placeholder="connection default" className={inp} disabled={!editor} />
              </label>
            </div>

            {/* Video package (Phase 4) — once the post reaches approval/published */}
            {(post.status === "final_approval" || post.status === "published") && editor && (
              <div className="flex flex-wrap items-center gap-2 text-xs border-t border-[var(--line)] pt-2" data-video-package>
                <b>Video:</b>
                <span className="text-[var(--mute)] flex-1 min-w-40">
                  Package this post into a short vertical video (Reels, Shorts, TikTok) — a storyboard queued on the <Link href="/videos" className="underline">Videos</Link> page.
                </span>
                <form action={createVideoPackageAction}>
                  <input type="hidden" name="blogPostId" value={post.id} />
                  <SubmitButton className="btn sm" pendingText="Packaging…"><Sparkles className="w-3.5 h-3.5" /> Create video package</SubmitButton>
                </form>
              </div>
            )}

            {/* Branded short (HeyGen HyperFrames cloud) — a title card themed from the
                workspace BrandKit. Distinct from the video package above. */}
            {(post.status === "final_approval" || post.status === "published") && editor && (
              <div className="text-xs border-t border-[var(--line)] pt-2" data-branded-short>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <b>Branded short:</b>
                  <span className="text-[var(--mute)] flex-1 min-w-40">
                    A 6s vertical title card from this workspace&apos;s brand colours & footer.
                    {brandedReadiness.mode === "local" && " Renders free on this server."}
                    {brandedReadiness.mode === "cloud" && " Renders on HeyGen's cloud (pay-per-credit)."}
                  </span>
                  {brandedReadiness.ready ? (
                    <form action={renderBrandedShortAction}>
                      <input type="hidden" name="blogPostId" value={post.id} />
                      <SubmitButton className="btn sm" pendingText="Rendering… (~1–2 min)"><Sparkles className="w-3.5 h-3.5" /> Render branded short</SubmitButton>
                    </form>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
                      Add a HeyGen key under <Link href="/admin/api-keys" className="underline">Settings → Keys</Link> (or run where Chrome is installed for free local rendering) to enable.
                    </span>
                  )}
                </div>
                {brandedShorts.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    {brandedShorts.map((s) => (
                      <div key={s.id} className="rounded-xl border border-[var(--line)] overflow-hidden flex flex-col">
                        {s.status === "done" && (s.storedUrl || s.videoUrl) ? (
                          <video src={s.storedUrl ?? s.videoUrl!} controls preload="none" className="w-full bg-black" />
                        ) : (
                          <div className="aspect-[9/16] max-h-56 grid place-items-center text-xs" style={{ background: "var(--panel)", color: "var(--mute)" }}>
                            {s.status === "rendering" ? "Rendering on HeyGen…" : s.error ? "Failed" : s.status}
                          </div>
                        )}
                        <div className="p-2 flex items-center gap-2">
                          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: `var(--${s.status === "done" ? "green" : s.status === "failed" ? "rose" : "amber"}-soft)`, color: `var(--${s.status === "done" ? "green" : s.status === "failed" ? "rose" : "amber"}-on)` }}>{s.status}</span>
                          <span className="text-2xs text-[var(--mute)] flex-1 truncate" title={s.error ?? s.eyebrow ?? ""}>{s.error ? s.error : s.eyebrow}</span>
                          {s.status === "done" && (s.storedUrl || s.videoUrl) && <a href={s.storedUrl ?? s.videoUrl!} download className="text-2xs underline">Download</a>}
                          {brandedShortForPost(s).ok && <UseInPostButton kind="branded" id={s.id} from="article" className="text-2xs underline inline-flex items-center gap-1" />}
                          <form action={deleteBrandedShortAction}>
                            <input type="hidden" name="id" value={s.id} />
                            <button className="text-2xs text-[var(--mute)] hover:text-[var(--rose-on)]" title="Delete" aria-label="Delete the branded short">✕</button>
                          </form>
                        </div>
                        {s.status === "done" && !s.storedUrl && s.videoUrl && (
                          <p className="px-2 pb-2 text-micro text-[var(--mute)]">⚠ HeyGen link only — expires; couldn&apos;t persist to storage.</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Social ideas from this article (Topics as the spine, 2026-09-21): the engine proposes angles as IDEAS on
                the board, which take the gate and are drafted into the queue like every other post. */}
            {post.status === "published" && (
              <p className="text-xs text-[var(--mute)] m-0 border-t border-[var(--line)] pt-2">
                {post._count.socialIdeas > 0
                  ? <>{post._count.socialIdeas} social idea{post._count.socialIdeas === 1 ? "" : "s"} came from this article — <Link href="/ideas?format=social" className="underline">see them on the board</Link>; the posts they become land on the Calendar with this article&apos;s link.</>
                  : <>The engine proposes this article&apos;s social angles as ideas on the <Link href="/ideas?format=social" className="underline">board</Link> on its next sweep; they are drafted into the queue with the article&apos;s link.</>}
              </p>
            )}
            {/* Social variants (FR-12) — once the post reaches approval/published */}
            {(post.status === "final_approval" || post.status === "published") && (
              <details className="text-xs border-t border-[var(--line)] pt-2" data-social-variants>
                <summary className="cursor-pointer select-none font-semibold">
                  Social variants <span className="font-mono font-normal text-[var(--mute)]">{post.variants.filter((v) => shares.get(v.id)?.state === "posted").length}/{post.variants.length} posted</span>
                </summary>
                {editor && (
                  <form action={generateSocialVariantsAction} className="mt-2">
                    <input type="hidden" name="postId" value={post.id} />
                    <SubmitButton className="btn sm" pendingText="Writing…"><Sparkles className="w-3.5 h-3.5" /> {post.variants.length ? "Regenerate" : "Generate"} variants</SubmitButton>
                  </form>
                )}
                {post.variants.length === 0 ? (
                  <p className="text-[var(--mute)] mt-2 mb-0">Generate LinkedIn / X / Instagram / Facebook copy from the article. {"{{URL}}"} becomes the published link.</p>
                ) : (
                  <ul className="flex flex-col gap-2 mt-2 p-0 list-none">
                    {post.variants.map((v) => {
                      const sent = shares.get(v.id) ?? { state: shareState(v.status, null), post: null };
                      const note = shareNote(sent);
                      return (
                      <li key={v.id} data-variant={sent.state} className="border-b border-[var(--line)] pb-2 last:border-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-mono font-semibold uppercase">{v.platform}</span>
                          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={SHARE_STYLE[sent.state]}>{SHARE_LABEL[sent.state]}</span>
                          <span className="flex-1" />
                          {editor && sent.state === "draft" && (
                            <form action={setSocialVariantStatusAction}>
                              <input type="hidden" name="id" value={v.id} />
                              <input type="hidden" name="status" value="approved" />
                              <button className="btn sm">Approve</button>
                            </form>
                          )}
                          {sent.post && <Link href={`/social/${sent.post.id}`} className="btn sm">Open the post</Link>}
                          {editor && canPost(sent.state) && (
                            <>
                              {/* Sending is an admin act, and only once the article is
                                  live — before that {{URL}} has nothing to point at (ART-11). */}
                              {admin && post.status === "published" && post.publishedUrl ? (
                                <form action={postSocialVariantAction}>
                                  <input type="hidden" name="id" value={v.id} />
                                  <SubmitButton className="btn sm" pendingText="Posting…"><Send className="w-3.5 h-3.5" /> {sent.state === "failed" ? "Try again" : "Post now"}</SubmitButton>
                                </form>
                              ) : (
                                <span className="text-micro text-[var(--mute)]">{admin ? "Post now opens once the article is live with its link" : "An admin posts it once the article is live"}</span>
                              )}
                            </>
                          )}
                          {editor && canMarkPosted(sent.state) && (
                              <form action={setSocialVariantStatusAction}>
                                <input type="hidden" name="id" value={v.id} />
                                <input type="hidden" name="status" value="posted" />
                                <button className="btn sm" title="Mark posted without publishing through a connected account">Mark posted</button>
                              </form>
                          )}
                          {editor && sent.state !== "posted" && (
                            <form action={deleteSocialVariantAction}>
                              <input type="hidden" name="id" value={v.id} />
                              <button className="btn sm" title="Delete" aria-label="Delete the variant"><Trash2 className="w-3.5 h-3.5" /></button>
                            </form>
                          )}
                        </div>
                        {note && <p className="m-0 mb-1" style={{ color: sent.state === "failed" ? "var(--rose-on)" : sent.state === "unknown" ? "var(--amber-on)" : "var(--mute)" }}>{note}</p>}
                        <p className="whitespace-pre-wrap text-[var(--slate)] m-0">{v.content.replaceAll("{{URL}}", post.publishedUrl ?? "{{URL}}")}</p>
                      </li>
                      );
                    })}
                  </ul>
                )}
              </details>
            )}

            {/* The read-back of what WordPress actually stored last time (FR-7). */}
            {editor && sent && (
              <details className="text-xs border-t border-[var(--line)] pt-2" data-publish-report>
                <summary className="cursor-pointer font-semibold">
                  Last publish report{" "}
                  <span className="font-mono text-micro font-normal text-[var(--mute)]">{sent.status} · {sent.seoTook ? `${sent.seo.length} SEO fields sent` : `${sent.seo.filter((s) => s.accepted).length}/${sent.seo.length} SEO fields stored`}</span>
                </summary>
                <ul className="mt-1 flex flex-col gap-1 p-0 list-none">
                  {sent.seo.map((s) => (
                    <li key={s.key} className="flex items-start gap-2">
                      {s.accepted || sent.seoTook ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--green-on)" }} /> : <X className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--rose-on)" }} />}
                      <span>
                        <span className="font-code">{s.key}</span>
                        <span className="text-[var(--mute)]"> · {sent.seoTook ? "sent (Rank Math doesn't say what it kept)" : s.accepted ? "stored" : s.stored === null ? "not stored (key may not be REST-registered)" : `stored a different value`}</span>
                      </span>
                    </li>
                  ))}
                  {sent.seoError && <li style={{ color: "var(--rose-on)" }}>SEO fields: {sent.seoError}.</li>}
                  {sent.seo.length === 0 && <li className="text-[var(--mute)]">No SEO plugin mapped — only the post content was sent.</li>}
                  {sent.ogImageUrl ? (
                    <li className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--green-on)" }} />
                      <span>OG image <span className="text-[var(--mute)]">· public at <a href={sent.ogImageUrl} target="_blank" rel="noreferrer" className="underline break-all">{sent.ogImageUrl}</a></span></span>
                    </li>
                  ) : sent.ogUploadError ? (
                    <li style={{ color: "var(--rose-on)" }}>OG image upload to the media library failed: {sent.ogUploadError}. Shares use the featured image instead.</li>
                  ) : null}
                  {sent.featuredUploadFailed && (
                    <li style={{ color: "var(--rose-on)" }}>Featured image upload to the media library failed{sent.featuredUploadError ? `: ${sent.featuredUploadError}` : ""}. The post is live without it — set the featured image in WordPress by hand, or fix the cause (a host upload limit, a bad file) before the next publish.</li>
                  )}
                  {sent.categories.missed.length > 0 && <li style={{ color: "var(--amber-on)" }}>Categories not applied: {sent.categories.missed.join(", ")}</li>}
                  {sent.tags.missed.length > 0 && <li style={{ color: "var(--amber-on)" }}>Tags not applied: {sent.tags.missed.join(", ")}</li>}
                  {sent.seoUnverified && <li style={{ color: "var(--amber-on)" }}>Could not read the post back — the results above are what we sent, not what WordPress stored.</li>}
                </ul>
              </details>
            )}
          </Group>

          {/* ── Review (FR-10): who owns it, the conversation, the citations ── */}
          <Group k="review" title="Review" g={groups.review} open={groupOpen === "review"}>
            {editor ? (
              <form action={assignReviewerAction} className="flex items-end gap-2">
                <input type="hidden" name="id" value={post.id} />
                <label className={`${lab} flex-1`}>
                  Reviewer
                  <select key={`reviewerId:${post.reviewerId ?? ""}`} name="reviewerId" defaultValue={post.reviewerId ?? ""} className={inp}>
                    <option value="">no reviewer</option>
                    {members.map((m) => <option key={m.userId} value={m.userId}>{m.user.name ?? m.user.email ?? m.userId}</option>)}
                  </select>
                </label>
                <SubmitButton className="btn sm">Assign</SubmitButton>
              </form>
            ) : (
              <p className="text-xs m-0">Reviewer: {post.reviewerId ? (memberName.get(post.reviewerId) ?? "a former member") : "none"}</p>
            )}

            {commentPolicy.block && (
              <p className="text-2xs m-0" style={{ color: openComments ? "var(--amber-on)" : "var(--mute)" }} data-comments-hold>
                Open comments hold final approval{openComments ? ` — ${openComments} to resolve first` : ""} · <Link href="/blog/brand" className="underline">Brand → Review policy</Link>
              </p>
            )}
            <h3 className="text-xs font-semibold m-0">Comments <span className="font-mono font-normal text-[var(--mute)]">{openComments} open</span></h3>
            {post.comments.length === 0 ? (
              <p className="text-xs text-[var(--mute)] m-0">No comments yet. Quote the words you mean, or type the heading; @name tells someone.</p>
            ) : (
              <ul className="flex flex-col gap-2 m-0 p-0 list-none" data-comment-list>
                {post.comments.map((c) => {
                  const present = anchorPresent(post.body, c.anchor);
                  const handles = c.mentionIds.flatMap((uid) => mentionHandlesById.get(uid) ?? []);
                  return (
                    <li key={c.id} id={`comment-${c.id}`} data-comment={c.resolved ? "resolved" : "open"} className="text-xs border-b border-[var(--line)] pb-2 last:border-0 scroll-mt-24" style={c.resolved ? { opacity: 0.6 } : undefined}>
                      {c.anchor && (
                        <p className="border-l-2 pl-2 mb-1 text-[var(--mute)]" style={{ borderColor: present ? "var(--amber)" : "var(--line)" }}>
                          {present && !c.resolved && post.body && commentHtml ? <a href={`#anchor-${c.id}`} className="hover:underline" title="Show this passage in the article">“{c.anchor}”</a> : <>“{c.anchor}”</>}
                          {!present && <span className="ml-1 font-mono text-micro" style={{ color: "var(--amber-on)" }} data-anchor-gone>· no longer in the article</span>}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap m-0">
                        {mentionSegments(c.body, handles).map((seg, i) => (seg.mention ? <b key={i} className="font-semibold" style={{ color: "var(--violet-on)" }} data-mention>{seg.text}</b> : <span key={i}>{seg.text}</span>))}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="font-mono text-micro text-[var(--mute)]">
                          {c.client ? <span data-comment-client="">From {c.client}, through the client link {commentAuthor(c.authorId)} sent</span> : commentAuthor(c.authorId)} · {formatZonedMoment(c.createdAt, readTz)}
                          {c.resolved && c.resolvedById ? <> · resolved by {commentAuthor(c.resolvedById)}{c.resolvedAt ? ` ${formatZonedMoment(c.resolvedAt, readTz)}` : ""}</> : null}
                        </span>
                        {editor && (
                          <>
                            <form action={resolveBlogCommentAction}>
                              <input type="hidden" name="id" value={c.id} />
                              <button className="btn text-2xs">{c.resolved ? "Reopen" : "Resolve"}</button>
                            </form>
                            {(c.authorId === membership.userId || admin) && (
                              <form action={deleteBlogCommentAction}>
                                <input type="hidden" name="id" value={c.id} />
                                <button className="btn text-2xs" title="Delete comment" aria-label="Delete comment"><Trash2 className="w-3 h-3" /></button>
                              </form>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {editor ? (
              <AnchoredCommentForm postId={post.id} html={commentHtml} anchors={commentMarks} members={mentionOptions} />
            ) : commentHtml ? (
              <details data-comment-text>
                <summary className="cursor-pointer select-none text-xs font-semibold mb-1">The article, with the passages comments are about</summary>
                <div className="max-h-[28rem] overflow-y-auto border border-[var(--line)] rounded-lg px-3 py-2">
                  <CommentableText html={commentHtml} anchors={commentMarks} />
                </div>
              </details>
            ) : null}
            {!commentHtml && post.body && (
              <Link href={articleHref(post.id, "review")} className="text-2xs underline text-[var(--mute)]" data-quote-link>
                {editor ? "Quote a passage: open Review with the article's text" : "See the passages the comments are about"}
              </Link>
            )}

            {/* Citations (truthfulness dossier) */}
            <h3 id="citations" className="text-xs font-semibold m-0 border-t border-[var(--line)] pt-2 scroll-mt-32">
              Citations <span className="font-mono font-normal text-[var(--mute)]">{post.citations.length - unverified}/{post.citations.length} verified</span>
            </h3>
            {takenOut.length > 0 && (
              <details className="text-xs" data-taken-out>
                <summary className="cursor-pointer">{outLine(takenOut.length)}</summary>
                <ul className="mt-1 mb-0 pl-4 flex flex-col gap-1">{takenOut.map((t, i) => <li key={i} className="break-words">{t}</li>)}</ul>
                <p className="mt-1 mb-0 text-2xs text-[var(--mute)]">If one of them is true and you can show it, write it back in with its source. A figure about your own company belongs on <Link href="/brand#different">Brand</Link>: new drafts keep what is there. The draft as the AI wrote it is under Versions.</p>
              </details>
            )}
            {post.status === "published" && (unverified > 0 || unsourced) && (
              <p className="text-xs text-[var(--mute)] m-0" data-live-note>
                A source you add, or words you take out, change Publisher&apos;s copy. The page on your site stays as it is until you {wpConn && post.wpPostId != null ? <Link href={`/blog/${post.id}/update`} className="underline">update it on WordPress</Link> : "replace it there"}.
              </p>
            )}
            {unsourced && <UnsourcedList of={unsourced} editor={editor} />}
            {post.citations.length === 0 ? unsourced ? null : (
              <p className="text-xs text-[var(--mute)] m-0">No claims to verify. AI drafts add a row here for every <span className="font-code">[NEEDS SOURCE]</span> marker.</p>
            ) : (
              <ul className="flex flex-col gap-2 m-0 p-0 list-none" data-citations>
                {post.citations.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-start gap-2 text-xs border-b border-[var(--line)] pb-2 last:border-0">
                    <span className="font-mono px-1.5 py-0.5 rounded-full shrink-0" style={c.verified ? { background: "var(--green-soft)", color: "var(--green-on)" } : { background: "var(--amber-soft)", color: "var(--amber-on)" }}>
                      {c.verified ? "verified" : "unverified"}
                    </span>
                    <span className="flex-1 min-w-40">
                      {c.claim}
                      {c.sourceUrl && <> <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="underline text-[var(--blue-on)] break-all">{c.sourceUrl}</a></>}
                    </span>
                    {editor && !c.verified && <SourceFinder id={c.id} found={c.found} />}
                    {editor && !c.verified && <TakeOut kind="claim" id={c.id} takeOut={c.takeOut} />}
                    {editor && !c.verified && (
                      <form action={verifyCitationAction} className="flex items-center gap-1 basis-full">
                        <input type="hidden" name="id" value={c.id} />
                        <input name="sourceUrl" placeholder="or paste a source URL" defaultValue={c.sourceUrl ?? ""} className="flex-1 text-xs" aria-label="Source URL" />
                        <button className="btn sm" title="Mark verified (needs a source URL)" aria-label="Mark verified"><Check className="w-3.5 h-3.5" /></button>
                      </form>
                    )}
                    {editor && (
                      <form action={deleteCitationAction} className="shrink-0">
                        <input type="hidden" name="id" value={c.id} />
                        <button className="btn sm" title="Remove claim" aria-label="Remove claim"><Trash2 className="w-3.5 h-3.5" /></button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {editor && (
              <form action={addCitationAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="postId" value={post.id} />
                <input name="claim" required placeholder="Add a claim to verify…" className="flex-1 min-w-40 text-xs" aria-label="Claim" />
                <input name="sourceUrl" placeholder="source URL (optional)" className="flex-1 min-w-32 text-xs" aria-label="Source URL" />
                <button className="btn sm">Add</button>
              </form>
            )}

            {/* E-IDE-04: a refresh is re-reviewed against what's live now — read from the site when Review is opened. */}
            {post.refreshStartedAt && post.wpPostId != null && (open === "review" ? (await (async () => {
              const cmp = await compareWithLive(workspace.id, post.id, { refresh: true });
              return (
                <details className="border-t border-[var(--line)] pt-2" data-refresh-diff="" open>
                  <summary className="cursor-pointer select-none text-xs font-semibold">What this refresh changes against the live article</summary>
                  {!cmp.ok ? (
                    <p className="text-xs text-[var(--mute)] mt-2 mb-0">{cmp.error}</p>
                  ) : cmp.unchanged ? (
                    <p className="text-xs text-[var(--mute)] mt-2 mb-0" data-refresh-unchanged="">Nothing yet — the revision reads the same as the live article.</p>
                  ) : (
                    <>
                      <p className="text-xs mt-2" data-refresh-stats={`${cmp.stats.added}/${cmp.stats.removed}`}>
                        <b>{cmp.stats.added}</b> word{cmp.stats.added === 1 ? "" : "s"} added, <b>{cmp.stats.removed}</b> removed
                        {cmp.title.changed && <> · the title changes</>}{cmp.excerpt.changed && <> · the description changes</>}
                        {cmp.imagesChanged.length > 0 && <> · new {cmp.imagesChanged.join(" and ")}</>} — read against the post on the site now.
                      </p>
                      {(cmp.stats.added > 0 || cmp.stats.removed > 0) && <DiffRows rows={cmp.rows} />}
                    </>
                  )}
                </details>
              );
            })()) : (
              <Link href={articleHref(post.id, "review")} className="text-xs underline border-t border-[var(--line)] pt-2" data-refresh-diff-link>See what this refresh changes against the live article</Link>
            ))}
          </Group>

          {/* ── Results: the live page's share tags, and search by day ── */}
          <Group k="results" title="Results" g={groups.results} open={groupOpen === "results"}>
            {post.publishedUrl && (
              // What the live page tells Facebook, LinkedIn and X (E-ART-05) —
              // stored by the SEO plugin is not the same as shown on the page.
              <div className="text-xs" data-live-head>
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <h3 className="text-xs font-semibold m-0">On the live page</h3>
                  <span className="text-[var(--mute)]">{publishReport?.liveHead ? <>checked {formatZonedMoment(new Date(publishReport.liveHead.at), readTz)}</> : "not checked yet"}</span>
                  <span className="flex-1" />
                  {editor && wpConn && (
                    <form action={checkLiveSocialTagsAction}>
                      <input type="hidden" name="postId" value={post.id} />
                      <SubmitButton className="btn sm" pendingText="Reading the page…" title="Read the article's page on the site: the title and description Google is shown, and the tags networks use for the share card">Check the live page</SubmitButton>
                    </form>
                  )}
                </div>
                {publishReport?.liveHead?.error ? (
                  <p className="m-0" style={{ color: "var(--amber-on)" }}>{publishReport.liveHead.error}</p>
                ) : publishReport?.liveHead?.checks ? (
                  <ul className="flex flex-col gap-1 m-0 p-0 list-none">
                    {publishReport.liveHead.checks.map((c) => (
                      <li key={c.tag} className="flex items-start gap-2" data-live-tag={c.tag} data-state={c.state}>
                        {c.state === "ok" ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--green-on)" }} /> : c.state === "warn" ? <CircleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--amber-on)" }} /> : <X className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: "var(--rose-on)" }} />}
                        <span><span className="font-code">{c.tag}</span> <span className="text-[var(--mute)]">· {c.note}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-0 text-[var(--mute)]">Published before the page was read after each publish — check it to see what Google and the share card are shown. The engine also reads it once a week.</p>
                )}
              </div>
            )}
            {post.publishedUrl && gscOn && (
              // Get found, part B: Google's own answer from URL Inspection — indexed or not, and why not.
              <div className="text-xs flex flex-col gap-1" data-index-status={indexRead ? (indexRead.error ? "refused" : String(isIndexed(indexRead))) : "unasked"}>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xs font-semibold m-0">In Google</h3>
                  <span className="text-[var(--mute)]">{indexRead ? <>asked {formatZonedMoment(new Date(indexRead.at), readTz)}</> : "not asked yet: the engine asks once a week"}</span>
                  <span className="flex-1" />
                  {editor && (
                    <form action={askGoogleIndexAction}>
                      <input type="hidden" name="postId" value={post.id} />
                      <SubmitButton className="btn sm" pendingText="Asking Google…" title="Ask Search Console's URL Inspection whether Google has indexed this page">Ask Google again</SubmitButton>
                    </form>
                  )}
                </div>
                {indexRead?.error ? (
                  <p className="m-0" style={{ color: "var(--amber-on)" }}>Google didn&apos;t answer: {indexRead.error}</p>
                ) : indexRead ? (
                  isIndexed(indexRead) ? (
                    <p className="m-0"><Check className="w-3.5 h-3.5 inline -mt-0.5" style={{ color: "var(--green-on)" }} /> Indexed{indexRead.coverage ? <> · <span className="text-[var(--mute)]">“{indexRead.coverage}”</span></> : null}{indexRead.lastCrawl ? <span className="text-[var(--mute)]"> · Google last read it {formatZonedMoment(new Date(indexRead.lastCrawl), readTz)}</span> : null}</p>
                  ) : (
                    <>
                      <p className="m-0"><CircleAlert className="w-3.5 h-3.5 inline -mt-0.5" style={{ color: "var(--amber-on)" }} /> <b>Not indexed.</b> Google says: “{indexRead.coverage ?? "no reason given"}”{indexRead.lastCrawl ? <span className="text-[var(--mute)]"> · last read {formatZonedMoment(new Date(indexRead.lastCrawl), readTz)}</span> : null}</p>
                      <p className="m-0 text-[var(--mute)]">{indexAdvice(indexRead)}</p>
                    </>
                  )
                ) : null}
              </div>
            )}
            {hasLivePage({ status: post.status, url: post.publishedUrl }) ? (
              open === "results" ? (
                // E-MEA-06: how it is doing — search by day, and the social posts that pointed here.
                <ArticlePerformance postId={post.id} workspaceId={workspace.id} publishedUrl={post.publishedUrl} timeZone={tz} admin={admin} />
              ) : (
                <Link href={articleHref(post.id, "results")} className="text-xs underline" data-results-link>Show search by day and the social posts that pointed here</Link>
              )
            ) : (
              <p className="text-xs text-[var(--mute)] m-0">Once it is live: clicks, position and visits from search, whether Google has indexed it, the check of what the live page shows Google and the share card, and the social posts that pointed here.</p>
            )}
          </Group>
        </aside>
      </div>
    </main>
  );
}

/** One of the eight groups beside the text: its name, a one-line summary and a state, opened one at a time. */
function Group({ k, title, g, open, children }: { k: GroupKey; title: string; g: GroupState; open: boolean; children: React.ReactNode }) {
  const hue = stateHue(g);
  return (
    <details name="article-group" id={`group-${k}`} data-group={k} open={open} className="card !p-0 group/g scroll-mt-24">
      <summary className="cursor-pointer select-none list-none flex items-center gap-2 px-3.5 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-2xs text-[var(--mute)] truncate" data-group-summary>{g.summary}</span>
        </span>
        <span className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ background: hue === "zebra" ? "var(--panel)" : `var(--${hue}-soft)`, color: hue === "zebra" ? "var(--slate)" : `var(--${hue}-on)` }} data-group-state>{g.state}</span>
        <ChevronDown className="w-4 h-4 text-[var(--mute)] transition-transform group-open/g:rotate-180" aria-hidden />
      </summary>
      <div className="px-3.5 pb-3.5 pt-2.5 flex flex-col gap-3 border-t border-[var(--line)]">{children}</div>
    </details>
  );
}

/** One line of the Improve menu: its own small form posting to the action the old Craft and Optimize cards used. */
function ImproveItem({ action, id, label, hint, pending }: { action: (fd: FormData) => Promise<void>; id: string; label: string; hint?: string; pending: string }) {
  return (
    <form action={action} role="none">
      <input type="hidden" name="id" value={id} />
      <SubmitButton className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-[var(--panel)] flex flex-col" pendingText={pending} role="menuitem">
        <span className="font-semibold">{label}</span>
        {hint && <span className="text-2xs text-[var(--mute)] font-normal">{hint}</span>}
      </SubmitButton>
    </form>
  );
}
