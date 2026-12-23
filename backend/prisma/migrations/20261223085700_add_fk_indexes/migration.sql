-- CreateIndex
CREATE INDEX "HuntNode_questNodeId_idx" ON "HuntNode"("questNodeId");

-- CreateIndex
CREATE INDEX "QuestCompletion_questNodeId_idx" ON "QuestCompletion"("questNodeId");

-- CreateIndex
CREATE INDEX "QuestNode_rewardBadgeId_idx" ON "QuestNode"("rewardBadgeId");

-- CreateIndex
CREATE INDEX "QuestNode_rewardItemId_idx" ON "QuestNode"("rewardItemId");

-- CreateIndex
CREATE INDEX "UserBadge_badgeId_idx" ON "UserBadge"("badgeId");

-- CreateIndex
CREATE INDEX "UserInventory_itemId_idx" ON "UserInventory"("itemId");
