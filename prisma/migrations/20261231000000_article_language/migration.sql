-- An article made in another language from one that exists (2026-12-30, lib/translate-article.ts).
ALTER TABLE "BlogPost" ADD COLUMN "language" TEXT;
ALTER TABLE "BlogPost" ADD COLUMN "translationOfId" TEXT;
ALTER TABLE "BlogPost" ADD COLUMN "translationNote" TEXT;

-- One version per language of an article.
CREATE UNIQUE INDEX "BlogPost_translationOfId_language_key" ON "BlogPost"("translationOfId", "language");

ALTER TABLE "BlogPost" ADD CONSTRAINT "BlogPost_translationOfId_fkey" FOREIGN KEY ("translationOfId") REFERENCES "BlogPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
