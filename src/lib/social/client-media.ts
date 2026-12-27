/**
 * What a client's approval page shows of a post's files (2026-12-27). Pure; `npm run eval:approvals`.
 *
 * Until then the page drew only what it could embed as a picture, so a post's video was left out without a word and a
 * client approved a post without being told it had one. Every video the post sends is listed now, a network's own
 * included; `/api/client-media/<token>/<n>` plays the nth of THIS list, so the page and the route can't disagree.
 */

/** The most pictures the page embeds. */
export const CLIENT_PICTURES = 4;

export type ClientVideo = {
  key: string;
  /** The accounts it goes to, when it doesn't go to all of them. */
  only: string[] | null;
};

export type ClientLeg = {
  /** The network and account, as the page names them. */
  name: string;
  /** The leg's own files; empty when it sends the post's. */
  own: string[];
};

export function clientMedia(post: string[], legs: ClientLeg[], isVideo: (key: string) => boolean): { pictures: string[]; videos: ClientVideo[] } {
  const videos = new Map<string, ClientVideo>();
  for (const key of [...post, ...legs.flatMap((l) => l.own)]) {
    if (!isVideo(key) || videos.has(key)) continue;
    const takers = legs.filter((l) => (l.own.length ? l.own : post).includes(key));
    // The post's own file that every account replaced with another goes nowhere.
    if (legs.length && !takers.length) continue;
    videos.set(key, { key, only: takers.length === legs.length ? null : takers.map((l) => l.name) });
  }
  return { pictures: post.filter((k) => !isVideo(k)).slice(0, CLIENT_PICTURES), videos: [...videos.values()] };
}
