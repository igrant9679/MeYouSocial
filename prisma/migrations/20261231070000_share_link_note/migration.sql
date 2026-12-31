-- What the person sent back through a link that asks for more than yes or no: an article hand-off keeps the live address (lib/web-handoff.ts).
ALTER TABLE "ShareLink" ADD COLUMN "answerNote" TEXT;
