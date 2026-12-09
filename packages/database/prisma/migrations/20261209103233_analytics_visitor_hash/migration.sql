-- AlterTable
ALTER TABLE "AnalyticsPageEvent" ADD COLUMN     "visitorHash" TEXT;

-- CreateIndex
CREATE INDEX "AnalyticsPageEvent_workspaceId_createdAt_visitorHash_idx" ON "AnalyticsPageEvent"("workspaceId", "createdAt", "visitorHash");
