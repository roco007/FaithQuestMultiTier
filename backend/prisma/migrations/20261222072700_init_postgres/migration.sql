-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN', 'CREATOR');

-- CreateEnum
CREATE TYPE "HuntStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ACTIVE', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "QuestType" AS ENUM ('LOCATION', 'PUZZLE', 'QUIZ', 'AR', 'CAMERA_QR');

-- CreateEnum
CREATE TYPE "CompletionStatus" AS ENUM ('COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ItemRarity" AS ENUM ('COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT,
    "avatarUrl" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "totalXp" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerProgress" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "currentXp" INTEGER NOT NULL DEFAULT 0,
    "xpForNextLevel" INTEGER NOT NULL DEFAULT 300,
    "rankTitle" VARCHAR(64) NOT NULL DEFAULT 'Novice Seeker',
    "currentStreak" INTEGER NOT NULL DEFAULT 0,
    "longestStreak" INTEGER NOT NULL DEFAULT 0,
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayerProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestNode" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "type" "QuestType" NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "radiusMeters" INTEGER NOT NULL DEFAULT 50,
    "clue" TEXT,
    "puzzle" JSONB,
    "category" VARCHAR(64),
    "iconName" TEXT,
    "xpReward" INTEGER NOT NULL DEFAULT 100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "rewardBadgeId" TEXT,
    "rewardItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestCompletion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questNodeId" TEXT NOT NULL,
    "status" "CompletionStatus" NOT NULL DEFAULT 'COMPLETED',
    "xpEarned" INTEGER NOT NULL DEFAULT 0,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "distanceMeters" INTEGER,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hunt" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "shareCode" TEXT NOT NULL,
    "status" "HuntStatus" NOT NULL DEFAULT 'DRAFT',
    "creatorId" TEXT NOT NULL,
    "endAnnouncement" TEXT NOT NULL DEFAULT '',
    "endCharacterAssetId" TEXT,
    "route" JSONB,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Hunt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HuntNode" (
    "id" TEXT NOT NULL,
    "huntId" TEXT NOT NULL,
    "questNodeId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "characterType" TEXT NOT NULL DEFAULT 'guardian',
    "characterAssetId" TEXT,
    "sponsorBannerId" TEXT,
    "altitudeMeters" INTEGER NOT NULL DEFAULT 0,
    "key" TEXT,
    "questions" JSONB,
    "isTreasure" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HuntNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HuntParticipant" (
    "id" TEXT NOT NULL,
    "huntId" TEXT NOT NULL,
    "userId" TEXT,
    "guestToken" VARCHAR(64),
    "currentNode" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "route" JSONB,
    "discoveredNodeIds" JSONB,
    "teamName" VARCHAR(80),
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "locationAt" TIMESTAMP(3),

    CONSTRAINT "HuntParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HuntCheckpointEvent" (
    "id" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "huntId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "routePosition" INTEGER NOT NULL,
    "reachedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "elapsedMs" INTEGER NOT NULL,

    CONSTRAINT "HuntCheckpointEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Badge" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "iconUrl" TEXT,
    "requirement" JSONB NOT NULL,
    "category" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Badge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserBadge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBadge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryItem" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "rarity" "ItemRarity" NOT NULL DEFAULT 'COMMON',
    "iconUrl" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserInventory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "obtainedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserInventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShortLink" (
    "code" VARCHAR(8) NOT NULL,
    "target" TEXT NOT NULL,
    "targetHash" CHAR(64) NOT NULL,
    "createdBy" TEXT,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShortLink_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerProgress_userId_key" ON "PlayerProgress"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshSession_tokenHash_key" ON "RefreshSession"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshSession_userId_idx" ON "RefreshSession"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestNode_slug_key" ON "QuestNode"("slug");

-- CreateIndex
CREATE INDEX "QuestNode_type_idx" ON "QuestNode"("type");

-- CreateIndex
CREATE INDEX "QuestNode_category_idx" ON "QuestNode"("category");

-- CreateIndex
CREATE INDEX "QuestCompletion_userId_completedAt_idx" ON "QuestCompletion"("userId", "completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "QuestCompletion_userId_questNodeId_key" ON "QuestCompletion"("userId", "questNodeId");

-- CreateIndex
CREATE UNIQUE INDEX "Hunt_shareCode_key" ON "Hunt"("shareCode");

-- CreateIndex
CREATE INDEX "Hunt_creatorId_idx" ON "Hunt"("creatorId");

-- CreateIndex
CREATE INDEX "Hunt_status_idx" ON "Hunt"("status");

-- CreateIndex
CREATE UNIQUE INDEX "HuntNode_huntId_sequence_key" ON "HuntNode"("huntId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "HuntNode_huntId_questNodeId_key" ON "HuntNode"("huntId", "questNodeId");

-- CreateIndex
CREATE INDEX "HuntParticipant_userId_idx" ON "HuntParticipant"("userId");

-- CreateIndex
CREATE INDEX "HuntParticipant_huntId_joinedAt_idx" ON "HuntParticipant"("huntId", "joinedAt");

-- CreateIndex
CREATE UNIQUE INDEX "HuntParticipant_huntId_userId_key" ON "HuntParticipant"("huntId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "HuntParticipant_huntId_guestToken_key" ON "HuntParticipant"("huntId", "guestToken");

-- CreateIndex
CREATE INDEX "HuntCheckpointEvent_huntId_reachedAt_idx" ON "HuntCheckpointEvent"("huntId", "reachedAt");

-- CreateIndex
CREATE INDEX "HuntCheckpointEvent_participantId_routePosition_idx" ON "HuntCheckpointEvent"("participantId", "routePosition");

-- CreateIndex
CREATE UNIQUE INDEX "HuntCheckpointEvent_participantId_nodeId_key" ON "HuntCheckpointEvent"("participantId", "nodeId");

-- CreateIndex
CREATE UNIQUE INDEX "Badge_slug_key" ON "Badge"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Badge_name_key" ON "Badge"("name");

-- CreateIndex
CREATE UNIQUE INDEX "UserBadge_userId_badgeId_key" ON "UserBadge"("userId", "badgeId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_slug_key" ON "InventoryItem"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_name_key" ON "InventoryItem"("name");

-- CreateIndex
CREATE UNIQUE INDEX "UserInventory_userId_itemId_key" ON "UserInventory"("userId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "ShortLink_targetHash_key" ON "ShortLink"("targetHash");

-- AddForeignKey
ALTER TABLE "PlayerProgress" ADD CONSTRAINT "PlayerProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshSession" ADD CONSTRAINT "RefreshSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestNode" ADD CONSTRAINT "QuestNode_rewardBadgeId_fkey" FOREIGN KEY ("rewardBadgeId") REFERENCES "Badge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestNode" ADD CONSTRAINT "QuestNode_rewardItemId_fkey" FOREIGN KEY ("rewardItemId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestCompletion" ADD CONSTRAINT "QuestCompletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestCompletion" ADD CONSTRAINT "QuestCompletion_questNodeId_fkey" FOREIGN KEY ("questNodeId") REFERENCES "QuestNode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hunt" ADD CONSTRAINT "Hunt_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HuntNode" ADD CONSTRAINT "HuntNode_huntId_fkey" FOREIGN KEY ("huntId") REFERENCES "Hunt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HuntNode" ADD CONSTRAINT "HuntNode_questNodeId_fkey" FOREIGN KEY ("questNodeId") REFERENCES "QuestNode"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HuntParticipant" ADD CONSTRAINT "HuntParticipant_huntId_fkey" FOREIGN KEY ("huntId") REFERENCES "Hunt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HuntParticipant" ADD CONSTRAINT "HuntParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HuntCheckpointEvent" ADD CONSTRAINT "HuntCheckpointEvent_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "HuntParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBadge" ADD CONSTRAINT "UserBadge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBadge" ADD CONSTRAINT "UserBadge_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "Badge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserInventory" ADD CONSTRAINT "UserInventory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserInventory" ADD CONSTRAINT "UserInventory_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Enable Row Level Security on every table in the exposed `public` schema.
-- The NestJS backend connects as the privileged Postgres role (which bypasses
-- RLS), while leaving no permissive policies denies direct access through the
-- Supabase Data (PostgREST) API for `anon` and `authenticated` roles.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlayerProgress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RefreshSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuestNode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuestCompletion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Hunt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HuntNode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HuntParticipant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HuntCheckpointEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Badge" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserBadge" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InventoryItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserInventory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ShortLink" ENABLE ROW LEVEL SECURITY;
