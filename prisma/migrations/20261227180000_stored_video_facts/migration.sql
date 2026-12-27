-- What a stored video is, kept with the file when Media's record of it is deleted (posts keep the file).
ALTER TABLE "StoredObject" ADD COLUMN "contentType" TEXT;
ALTER TABLE "StoredObject" ADD COLUMN "durationSec" DOUBLE PRECISION;
