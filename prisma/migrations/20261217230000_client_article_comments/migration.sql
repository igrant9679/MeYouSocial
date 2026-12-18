-- Roadmap step 2a: a client's send-back on an article is a comment that names the client.
ALTER TABLE "BlogComment" ADD COLUMN "client" TEXT;
