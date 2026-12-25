-- Roadmap step 4: an editor's reply waiting for an admin can answer one comment under the post, not only the post.
ALTER TABLE "InboxReplyDraft" ADD COLUMN "commentId" TEXT;
ALTER TABLE "InboxReplyDraft" ADD COLUMN "commentAuthor" TEXT;
