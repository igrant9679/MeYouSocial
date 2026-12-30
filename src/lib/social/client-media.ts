/**
 * What a client's approval page shows of a post (2026-12-27). Pure; `npm run eval:approvals`.
 *
 * A network can have its own text, files, title and first comment, and the page showed the post's main text and pictures
 * only — so a client approved wording they never saw. Now the accounts that get the same text and files are one VERSION,
 * each version is shown whole, and what only some of its accounts take (a title, a first comment) says whose it is. The
 * main text is shown only where an account sends it.
 *
 * `files` is every file shown, once; `/api/client-media/<token>/<n>` serves the nth of THIS list, so the page and the
 * route can't disagree.
 */

export type ClientExtra = { label: string; value: string };

export type ClientLeg = {
  /** The network, account and format, as the page names them. */
  name: string;
  /** The leg's own text, or null when it sends the post's. */
  text: string | null;
  /** The leg's own files; empty when it sends the post's. */
  files: string[];
  /** It sends no file at all, whatever the post has: a poll. */
  bare?: boolean;
  /** Its title, first comment and link, where it has them. */
  extras: ClientExtra[];
};

export type ClientVersion = {
  /** The accounts that get it; empty while no account is chosen. */
  names: string[];
  text: string;
  /** Places in `files`. */
  files: number[];
  /** `only` names the accounts that take it, when not every one of the version's does. */
  extras: (ClientExtra & { only: string[] | null })[];
};

export function clientVersions(
  post: { text: string; files: string[]; extras: ClientExtra[] },
  legs: ClientLeg[],
  isVideo: (key: string) => boolean,
): { versions: ClientVersion[]; files: { key: string; video: boolean }[] } {
  // No account chosen yet: the post as it was written.
  const takers = legs.length ? legs : [{ name: "", text: null, files: [], extras: post.extras }];
  const groups = new Map<string, { text: string; keys: string[]; legs: ClientLeg[] }>();
  for (const l of takers) {
    const text = l.text ?? post.text;
    const keys = [...new Set(l.bare ? [] : l.files.length ? l.files : post.files)];
    const same = JSON.stringify([text.trim(), keys]);
    const g = groups.get(same);
    if (g) g.legs.push(l);
    else groups.set(same, { text, keys, legs: [l] });
  }

  const files: string[] = [];
  const place = (key: string) => (files.includes(key) ? files.indexOf(key) : files.push(key) - 1);
  const versions = [...groups.values()].map((g) => {
    const extras = new Map<string, ClientExtra & { legs: ClientLeg[] }>();
    for (const l of g.legs) {
      for (const e of l.extras) {
        const id = JSON.stringify([e.label, e.value]);
        const seen = extras.get(id);
        if (seen) seen.legs.push(l);
        else extras.set(id, { ...e, legs: [l] });
      }
    }
    return {
      names: unique(g.legs),
      text: g.text,
      files: g.keys.map(place),
      extras: [...extras.values()].map((e) => ({ label: e.label, value: e.value, only: e.legs.length === g.legs.length ? null : unique(e.legs) })),
    };
  });
  return { versions, files: files.map((key) => ({ key, video: isVideo(key) })) };
}

const unique = (legs: ClientLeg[]) => [...new Set(legs.map((l) => l.name).filter(Boolean))];
