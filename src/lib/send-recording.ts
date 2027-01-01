import { PIECE_BYTES } from "@/lib/recording-text";

/**
 * In the browser: sends a recording in pieces, then reads how far the listening is, a line at a time (the other side is lib/recording-in.ts).
 */
export async function sendRecording<T extends { problem?: string; again?: boolean }>(to: string, f: File, tell: (line: string) => void, left: AbortSignal, headers: Record<string, string> = {}): Promise<T | { problem: string; again?: boolean }> {
  const id = crypto.randomUUID(), broke = { problem: `${f.name}: the connection broke off before it was written down. Try again.`, again: true };
  const address = (at: number) => `${to}${to.includes("?") ? "&" : "?"}${new URLSearchParams({ id, name: f.name, type: f.type, size: String(f.size), at: String(at) })}`;
  for (let at = 0; at < f.size; at += PIECE_BYTES) {
    tell(f.size > PIECE_BYTES ? `Sending ${f.name}: ${Math.floor((100 * at) / f.size)}%` : `Sending ${f.name}…`);
    let r: Response | null = null;
    // A phone loses its line for a moment: the same piece again, which the server keeps once.
    for (let go = 0; !r && go < 3 && !left.aborted; go++) {
      r = await fetch(address(at), { method: "POST", body: f.slice(at, at + PIECE_BYTES), headers: { ...headers, "content-type": "application/octet-stream" }, signal: left }).catch(() => null);
      if (!r) await new Promise((x) => setTimeout(x, 1500 * (go + 1)));
    }
    // Signed out meanwhile: the answer is the sign-in page.
    if (r?.redirected) return { problem: "You are signed out. Sign in again in another tab, then come back here and try again.", again: true };
    if (!r?.ok || !r.body) return broke;
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        rest += value ?? "";
        const lines = rest.split("\n");
        rest = done ? "" : lines.pop() ?? "";
        for (const l of lines.filter(Boolean)) {
          const o = JSON.parse(l) as T & { type: string; line?: string };
          if (o.type === "step" && o.line) tell(o.line);
          if (o.type === "done") return o;
        }
        if (done) break;
      }
    } catch { return broke; }
  }
  return f.size ? broke : { problem: `${f.name} is empty.` };
}
