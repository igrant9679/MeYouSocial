/**
 * The Record button. ⚠ Off until the owner says yes: every page of ours forbids the microphone (`Permissions-Policy`, next.config.ts reads
 * this), and a page reached without a reload keeps the first page's rule, so it can't be lifted for one page alone.
 */
export const MIC_ON_PAGES: boolean = false;
