import { PenSquare } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { videoToPostAction } from "@/app/actions/video-to-post";

/**
 * Use in a post (lib/video-to-post.ts): a finished video joins Media and Compose opens with it attached. Shown only
 * where `renderVideoForPost` / `brandedShortForPost` say the video can be posted, to editors. `from` is where a
 * refusal comes back to. Never a filled button: it sits beside Download.
 */
export function UseInPostButton({
  kind,
  id,
  from,
  className = "btn sm",
  role,
}: {
  kind: "render" | "branded";
  id: string;
  from: "render" | "list" | "article";
  className?: string;
  role?: "menuitem";
}) {
  return (
    <form action={videoToPostAction} className="contents">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="from" value={from} />
      <SubmitButton
        className={className}
        role={role}
        pendingText="Opening Compose…"
        title="Keep it in Media and open Compose with it attached"
        data-use-in-post={kind}
      >
        <PenSquare className="w-[1.1em] h-[1.1em] shrink-0" aria-hidden /> Use in a post
      </SubmitButton>
    </form>
  );
}
