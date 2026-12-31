/** A figure found on the company's website (lib/site-facts.ts). Apart from its rules, so Brand's page carries only this. */
export type SiteFact = { text: string; url: string; page: string };

/** The entry's second line on Brand: where the company says it, so an article can link there. */
export const factSource = (f: SiteFact) => `Stated on ${f.url}`;
