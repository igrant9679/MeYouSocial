"use client";

import { useEffect, useRef, useState } from "react";
import { FileQuestion, Play, X } from "lucide-react";

/**
 * One stored picture or video, small. A video shows its opening frame under a play mark; an `<img>` can't draw one, and
 * showed a broken picture until 2026-12-27.
 *
 * `video` is what Media's record says (`videosAmong`: a Drive key has no extension). The record can be gone while the
 * post keeps its file (deleting from Media removes the row only), so a picture that won't load is tried as a video, and
 * only then given up on. `className` sizes the picture or the video itself.
 *
 * `opens`: pressing a picture opens it full size in a new tab; a video plays in a window over the page. ⚠ Never link to
 * a video's own address: a stored file is served sandboxed (`STORED_FILE_CSP`), and a browser won't play it there.
 */
export function MediaThumb({ opens = false, ...thumb }: { src: string; video: boolean; alt: string; className?: string; opens?: boolean }) {
  const [view, setView] = useState<View>(thumb.video ? "video" : "picture");
  const small = <Small {...thumb} view={view} setView={setView} />;
  if (!opens || view === "neither") return small;
  if (view === "video") return <Plays src={thumb.src} alt={thumb.alt}>{small}</Plays>;
  return <a href={thumb.src} target="_blank" rel="noreferrer" title="Open full size" className="block">{small}</a>;
}

type View = "picture" | "video" | "neither";

/** The small video as a button, and the window it plays in. The player is there only while the window is open. */
function Plays({ src, alt, children }: { src: string; alt: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) box.current?.showModal();
  }, [open]);
  // Not left to the dialog's `close` event alone: a browser that sends it late, or never, left a window that couldn't open again.
  const shut = () => {
    box.current?.close();
    setOpen(false);
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Play the video" aria-label={`Play: ${alt}`} className="block p-0 border-0 bg-transparent cursor-pointer max-w-full text-left">
        {children}
      </button>
      {open && (
        <dialog
          ref={box}
          onClose={() => setOpen(false)}
          onClick={(e) => { if (e.target === e.currentTarget) shut(); }}
          // Escape closes this window alone, not the panel under it.
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.nativeEvent.stopImmediatePropagation();
            shut();
          }}
          aria-label={alt}
          className="m-auto p-0 border-0 bg-transparent max-w-[94vw] max-h-[92vh] backdrop:bg-black/70"
          data-video-window
        >
          <div className="flex flex-col items-end gap-2">
            <button type="button" className="btn sm" onClick={shut}><X className="w-3.5 h-3.5" /> Close</button>
            <video src={src} controls autoPlay playsInline className="max-w-[94vw] max-h-[80vh] rounded-lg bg-black" />
          </div>
        </dialog>
      )}
    </>
  );
}

function Small({ src, alt, className = "", view, setView }: { src: string; alt: string; className?: string; view: View; setView: (v: View) => void }) {
  const img = useRef<HTMLImageElement>(null);
  const clip = useRef<HTMLVideoElement>(null);

  // A file that failed before the page came alive sent its error to nobody: ask the element.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth === 0) setView("video");
    if (clip.current?.error) setView("neither");
  }, [setView]);

  if (view === "picture") {
    // eslint-disable-next-line @next/next/no-img-element -- stored files are session-gated; next/image's optimiser fetches without the session
    return <img ref={img} src={src} alt={alt} loading="lazy" className={className} onError={() => setView("video")} data-thumb="picture" />;
  }
  if (view === "neither") {
    return (
      <span role="img" aria-label={`${alt} (can't be shown here)`} title="This file can't be shown here" className={`${className} min-h-10 grid place-items-center text-[var(--mute)] bg-[var(--zebra)]`} data-thumb="neither">
        <FileQuestion className="w-4 h-4" aria-hidden />
      </span>
    );
  }
  return (
    <span className="relative block shrink-0" data-thumb="video">
      {/* #t: a phone draws nothing until it is told which moment to show. */}
      <video ref={clip} src={`${src}#t=0.1`} preload="metadata" muted playsInline aria-label={alt} className={`${className} bg-black pointer-events-none`} onError={() => setView("neither")} />
      <span className="absolute inset-0 grid place-items-center pointer-events-none" aria-hidden>
        <span className="w-5 h-5 rounded-full grid place-items-center bg-black/60 text-white">
          <Play className="w-3 h-3 fill-current" />
        </span>
      </span>
    </span>
  );
}
