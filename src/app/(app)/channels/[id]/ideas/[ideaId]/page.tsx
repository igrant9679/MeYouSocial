import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ArrowLeft, PenLine, Archive } from "lucide-react";
import { notFound } from "next/navigation";
import { requireChannel } from "@/lib/channel";
import { db } from "@/lib/db";
import { formatNum } from "@/lib/intel";
import { OutlierChip } from "@/components/OutlierChip";
import { writeIdeaToCanvasAction, updateIdeaStatusAction } from "@/app/actions/ideas";
import { setIdeaMeritAction } from "@/app/actions/growth";
import { IdeaClaims } from "@/components/IdeaClaims";
import { canEdit } from "@/lib/acl";
import { ideaSaysOne } from "@/lib/idea-claims-run";
import { evidenceCount } from "@/lib/idea-evidence";
import { IdeaEvidenceList } from "@/components/IdeaEvidenceList";

// Idea detail with all required fields + Write action.

export default async function IdeaDetailPage({ params }: { params: Promise<{ id: string; ideaId: string }> }) {
  const { id, ideaId } = await params;
  const { workspace, membership } = await requireChannel(id);

  const idea = await db.idea.findFirst({
    where: { id: ideaId, channelId: id },
    include: { sourceVideo: { include: { intelChannel: true } } },
  });
  if (!idea) notFound();
  const bare = await ideaSaysOne(workspace.id, "video", idea.id);

  return (
    <div className="w-full">
      <Link href={`/ideas?channel=${id}`} className="text-xs font-mono text-[var(--mute)] hover:text-[var(--accent-on)] flex items-center gap-1 mb-3"><ArrowLeft className="w-3 h-3" /> Back to Ideas</Link>

      <div className="card mb-4">
        <div className="flex items-center gap-2 mb-3">
          <OutlierChip score={idea.outlierScore} views={idea.sourceVideo?.views} label />
          <span className="text-xs font-mono uppercase text-[var(--mute)]">{idea.status}</span>
          {idea.suggestedLength && <span className="text-xs text-[var(--mute)]">· {idea.suggestedLength}</span>}
        </div>
        <h1 className="font-mono font-bold text-2xl leading-tight mb-3">{idea.title}</h1>
        {idea.topic && (<>
          <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)] mt-3">Topic</h3>
          <p className="text-sm">{idea.topic}</p>
        </>)}
        {idea.strategy && (<>
          <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)] mt-3">Strategy / why it works</h3>
          <p className="text-sm whitespace-pre-wrap">{idea.strategy}</p>
        </>)}
        {/* What it was drawn from (Reach, part dc): the discussions discovery cited, as links. */}
        {evidenceCount(idea.evidence) > 0 && (<>
          <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)] mt-3">Drawn from</h3>
          <div className="text-sm"><IdeaEvidenceList raw={idea.evidence} /></div>
        </>)}
      </div>

      {bare && <div className="mb-4"><IdeaClaims format="video" id={idea.id} {...bare} editor={canEdit(membership.role)} sources={evidenceCount(idea.evidence) > 0} /></div>}

      {idea.sourceVideo && (
        <div className="card mb-4">
          <h2 className="font-mono text-sm font-bold mb-2">Source outlier</h2>
          <div className="flex items-center gap-3">
            <OutlierChip score={idea.sourceVideo.outlierScore} />
            <div className="flex-1 min-w-0">
              <Link href={`/intel/videos/${idea.sourceVideo.id}`} className="font-semibold text-sm hover:text-[var(--accent-on)] truncate block">{idea.sourceVideo.title}</Link>
              <div className="text-xs text-[var(--mute)]">{idea.sourceVideo.intelChannel.name} · {formatNum(idea.sourceVideo.views)} views</div>
            </div>
          </div>
        </div>
      )}

      {/* idea merit tag */}
      <form action={setIdeaMeritAction} className="card mb-4 flex items-end gap-2 max-w-md">
        <input type="hidden" name="ideaId" value={idea.id} />
        <label className="flex flex-col gap-1 flex-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Idea merit (content-mix balancing)</span>
          <select key={`merit:${idea.merit ?? ""}`} name="merit" defaultValue={idea.merit ?? ""} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="">—</option>
            <option value="pillar">Content pillar</option>
            <option value="trending">Trending topic</option>
            <option value="experiment">Experiment</option>
          </select>
        </label>
        <button type="submit" className="btn sm">Save</button>
      </form>

      <div className="flex gap-2">
        <form action={writeIdeaToCanvasAction}>
          <input type="hidden" name="ideaId" value={idea.id} />
          <SubmitButton className="btn primary flex items-center gap-2"><PenLine className="w-4 h-4" /> Write this</SubmitButton>
        </form>
        <form action={updateIdeaStatusAction}>
          <input type="hidden" name="ideaId" value={idea.id} />
          <input type="hidden" name="status" value="archived" />
          <button type="submit" className="btn flex items-center gap-2"><Archive className="w-4 h-4" /> Archive</button>
        </form>
      </div>
    </div>
  );
}
