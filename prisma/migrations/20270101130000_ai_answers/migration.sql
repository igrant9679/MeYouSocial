-- What AI assistants answer to buyers' questions (lib/ai-answers.ts).
CREATE TABLE "AiAnswer" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "round" TIMESTAMP(3) NOT NULL,
    "question" TEXT NOT NULL,
    "assistant" TEXT NOT NULL,
    "answer" TEXT NOT NULL DEFAULT '',
    "names" TEXT,
    "sources" TEXT NOT NULL DEFAULT '[]',
    "problem" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiAnswer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiAnswer_workspaceId_round_assistant_question_key" ON "AiAnswer"("workspaceId", "round", "assistant", "question");

ALTER TABLE "AiAnswer" ADD CONSTRAINT "AiAnswer_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
