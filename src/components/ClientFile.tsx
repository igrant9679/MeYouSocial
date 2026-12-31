"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One of a post's pictures or videos on a client's approval page. One that can't be shown is said, never left out: the
 * client is answering for a post that has it.
 */
export function ClientFile({ src, video, words }: { src: string; video: boolean; /** What it shows, sent with it for people who can't see it. */ words?: string | null }) {
  const img = useRef<HTMLImageElement>(null);
  const clip = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  // A file that failed before the page came alive sent its error to nobody: ask the element.
  useEffect(() => {
    if (clip.current?.error || (img.current?.complete && img.current.naturalWidth === 0)) setBroken(true);
  }, []);
  const mark = { "data-approval-file": broken ? "broken" : video ? "video" : "picture" };
  if (broken) {
    return <p {...mark} className="col-span-2 text-sm m-0 rounded-lg p-3 bg-[var(--zebra)]">This post has a {video ? "video" : "picture"} that can&apos;t be shown here. Ask whoever sent you this link to show it to you before you answer.</p>;
  }
  if (video) {
    // #t: a phone draws nothing until it is told which moment to show.
    return <video {...mark} ref={clip} src={`${src}#t=0.1`} controls preload="metadata" playsInline aria-label="The post's video" className="col-span-2 block w-full max-h-[70vh] rounded-lg bg-black" onError={() => setBroken(true)} />;
  }
  return (
    <figure className="m-0">
      {/* eslint-disable-next-line @next/next/no-img-element -- opened by the client's link alone; next/image's optimiser would keep a copy */}
      <img {...mark} ref={img} src={src} alt={words || "The post's picture"} className="w-full rounded-lg" onError={() => setBroken(true)} />
      {words && <figcaption className="text-2xs text-[var(--mute)] mt-1 break-words" data-approval-words="">Read out to people who can&apos;t see it: {words}</figcaption>}
    </figure>
  );
}
