-- CreateEnum
CREATE TYPE "HuntChallengeType" AS ENUM ('KEY_QUIZ', 'QR_SCAN', 'PHOTO_PROOF');

-- CreateEnum
CREATE TYPE "PhotoSubmissionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "HuntNode"
ADD COLUMN "challengeType" "HuntChallengeType" NOT NULL DEFAULT 'KEY_QUIZ',
ADD COLUMN "hintPenaltyPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "hintPenaltySeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "photoPrompt" TEXT,
ADD COLUMN "points" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN "qrExpectedValue" VARCHAR(256);

-- AlterTable
ALTER TABLE "HuntParticipant"
ADD COLUMN "hintPenaltyPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "penaltySeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "score" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "usedHintNodeIds" JSONB;

-- CreateTable
CREATE TABLE "PhotoSubmission" (
    "id" TEXT NOT NULL,
    "huntId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "publicUrl" TEXT NOT NULL,
    "note" TEXT,
    "status" "PhotoSubmissionStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhotoSubmission_huntId_status_idx" ON "PhotoSubmission"("huntId", "status");

-- CreateIndex
CREATE INDEX "PhotoSubmission_participantId_nodeId_idx" ON "PhotoSubmission"("participantId", "nodeId");

-- CreateIndex
CREATE INDEX "PhotoSubmission_nodeId_idx" ON "PhotoSubmission"("nodeId");

-- AddForeignKey
ALTER TABLE "PhotoSubmission" ADD CONSTRAINT "PhotoSubmission_huntId_fkey" FOREIGN KEY ("huntId") REFERENCES "Hunt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoSubmission" ADD CONSTRAINT "PhotoSubmission_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "HuntParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhotoSubmission" ADD CONSTRAINT "PhotoSubmission_nodeId_fkey" FOREIGN KEY ("nodeId") REFERENCES "HuntNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep Supabase RLS enabled consistently across all public tables.
ALTER TABLE "PhotoSubmission" ENABLE ROW LEVEL SECURITY;
