-- Get found, part E: keyword difficulty and the questions Google lists under "People also ask", kept on the keyword.
ALTER TABLE "Keyword" ADD COLUMN "difficulty" INTEGER;
ALTER TABLE "Keyword" ADD COLUMN "difficultyAt" TIMESTAMP(3);
ALTER TABLE "Keyword" ADD COLUMN "questions" TEXT;
ALTER TABLE "Keyword" ADD COLUMN "questionsAt" TIMESTAMP(3);
ALTER TABLE "Keyword" ADD COLUMN "questionsSource" TEXT;
