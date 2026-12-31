-- What a stored picture shows or says, for people who can't see it (lib/social/picture-words.ts). Null = nobody said.
ALTER TABLE "StoredObject" ADD COLUMN "altText" TEXT;
