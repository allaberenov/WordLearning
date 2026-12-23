CREATE TYPE "PracticeLessonStatus" AS ENUM ('GENERATING', 'ACTIVE', 'COMPLETED', 'ABANDONED', 'FAILED');

CREATE TABLE "PracticeLesson" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "status" "PracticeLessonStatus" NOT NULL DEFAULT 'GENERATING',
    "exercises" JSONB,
    "results" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "position" INTEGER NOT NULL DEFAULT 0,
    "dialogueNode" INTEGER,
    "dialogueOk" BOOLEAN NOT NULL DEFAULT true,
    "usedHint" BOOLEAN NOT NULL DEFAULT false,
    "lastRequestId" TEXT,
    "reply" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PracticeLesson_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PracticeLesson_userId_requestId_key" ON "PracticeLesson"("userId", "requestId");
CREATE INDEX "PracticeLesson_userId_status_idx" ON "PracticeLesson"("userId", "status");
CREATE INDEX "PracticeLesson_userId_deckId_createdAt_idx" ON "PracticeLesson"("userId", "deckId", "createdAt");

ALTER TABLE "PracticeLesson" ADD CONSTRAINT "PracticeLesson_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PracticeLesson" ADD CONSTRAINT "PracticeLesson_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
