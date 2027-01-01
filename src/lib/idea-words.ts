/** Small words about ideas with nothing behind them, for the browser and the server alike (no imports). */

export const ideas = (n: number) => `${n} ${n === 1 ? "idea" : "ideas"}`;

/**
 * Why an idea was rejected (E-IDE-18): one click after rejecting, kept on the
 * idea, and fed back into discovery so the same KIND of idea isn't proposed
 * again — "the team rejected these" with the reason beside each title.
 */
export const REJECT_REASONS = {
  off_brand: "Off-brand",
  duplicate: "Already covered",
  too_broad: "Too broad",
  wrong_audience: "Wrong audience",
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;
export const isRejectReason = (v: unknown): v is RejectReason => typeof v === "string" && Object.prototype.hasOwnProperty.call(REJECT_REASONS, v);

/** A blank somebody was meant to fill in: "How [Industry Leader] does it", "Save XX%". Not "[Full Guide]". */
export const hasBlank = (title: string): boolean =>
  /[[{<](?:insert|add|enter)\s[^\]}>]*[\]}>]|[[{<](?:[\w' -]+ )?(?:name|company|industry|leader|competitor|number|product|service|topic|city|brand|customer|client|audience|niche|x+)[\]}>]|(?:^|\s)\$?X{1,3}%|\$X{1,3}\b/i.test(title);
export const BLANK_WHY = "Its title has a blank in it that nobody filled in.";

/** The button's own words. */
export function pressText(yes: number, no: number): string {
  if (!yes && !no) return "Choose Approve or Reject first";
  return yes && no ? `Approve ${yes}, reject ${no}` : yes ? `Approve ${ideas(yes)}` : `Reject ${ideas(no)}`;
}
