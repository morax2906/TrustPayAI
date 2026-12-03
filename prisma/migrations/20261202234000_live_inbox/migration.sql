-- CreateEnum
CREATE TYPE "ChannelSource" AS ENUM ('chrome_extension', 'pwa_share', 'email_inbound', 'telegram_bot', 'manual_webhook');

-- CreateTable
CREATE TABLE "IngestChannel" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" "ChannelSource" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "lastFour" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "autoAi" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InboxEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT,
    "source" "ChannelSource" NOT NULL,
    "platform" TEXT NOT NULL,
    "senderLabel" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "quickScore" INTEGER NOT NULL,
    "quickLevel" TEXT NOT NULL,
    "quickSignals" JSONB NOT NULL,
    "aiSummary" JSONB,
    "scanId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "InboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IngestChannel_tokenHash_key" ON "IngestChannel"("tokenHash");

-- CreateIndex
CREATE INDEX "IngestChannel_userId_active_idx" ON "IngestChannel"("userId", "active");

-- CreateIndex
CREATE INDEX "InboxEvent_userId_receivedAt_idx" ON "InboxEvent"("userId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "InboxEvent_userId_contentHash_senderLabel_key" ON "InboxEvent"("userId", "contentHash", "senderLabel");

-- AddForeignKey
ALTER TABLE "IngestChannel" ADD CONSTRAINT "IngestChannel_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboxEvent" ADD CONSTRAINT "InboxEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboxEvent" ADD CONSTRAINT "InboxEvent_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "IngestChannel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Supabase exposes the public schema through its REST API; keep RLS enabled with no public policies.
ALTER TABLE "IngestChannel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InboxEvent" ENABLE ROW LEVEL SECURITY;
