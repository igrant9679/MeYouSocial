/** An ElevenLabs voice id: letters and digits (20 today). Checked so a pasted name or URL fails with a reason. Pure. */
export function looksLikeVoiceId(v: string): boolean {
  return /^[A-Za-z0-9]{12,40}$/.test(v.trim());
}
