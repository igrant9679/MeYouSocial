"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One of a post's videos on a client's approval page. One that can't be played is said, never left out: the client is
 * answering for a post that has a video.
 */
export function ClientVideo({ src, note }: { src: string; note: string | null }) {
  const clip = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  // A video that failed before the page came alive sent its error to nobody: ask the element.
  useEffect(() => {
    if (clip.current?.error) setBroken(true);
  }, []);
  return (
    <figure className="m-0" data-approval-video={broken ? "broken" : "plays"}>
      {broken ? (
        <p className="text-sm m-0 rounded-lg p-3 bg-[var(--zebra)]">This post has a video, but it can&apos;t be played here. Ask whoever sent you this link to show it to you before you answer.</p>
      ) : (
        // #t: a phone draws nothing until it is told which moment to show.
        <video ref={clip} src={`${src}#t=0.1`} controls preload="metadata" playsInline aria-label="The post's video" className="block w-full max-h-[70vh] rounded-lg bg-black" onError={() => setBroken(true)} />
      )}
      {note && <figcaption className="text-2xs text-[var(--mute)] mt-1">{note}</figcaption>}
    </figure>
  );
}
