"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One of a post's pictures or videos on a client's approval page. One that can't be shown is said, never left out: the
 * client is answering for a post that has it.
 */
export function ClientFile({ src, video }: { src: string; video: boolean }) {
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
  // eslint-disable-next-line @next/next/no-img-element -- opened by the client's link alone; next/image's optimiser would keep a copy
  return <img {...mark} ref={img} src={src} alt="The post's picture" className="w-full rounded-lg" onError={() => setBroken(true)} />;
}
