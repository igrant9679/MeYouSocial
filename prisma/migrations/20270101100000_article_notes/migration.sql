-- What a person gave an article to be written from: a transcript, their notes, a document.
CREATE TABLE "BlogPostNotes" (
    "postId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BlogPostNotes_pkey" PRIMARY KEY ("postId")
);
ALTER TABLE "BlogPostNotes" ADD CONSTRAINT "BlogPostNotes_postId_fkey" FOREIGN KEY ("postId") REFERENCES "BlogPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
