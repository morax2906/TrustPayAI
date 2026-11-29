-- Recipient of a transaction. Account numbers are stored encrypted (recipientAccountEnc),
-- as a keyed hash for lookups (recipientAccountHash) and as the last 4 digits for display.
-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "recipientAccountEnc" TEXT,
ADD COLUMN     "recipientAccountHash" TEXT,
ADD COLUMN     "recipientAccountLast4" TEXT,
ADD COLUMN     "recipientName" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_userId_recipientAccountHash_idx" ON "Transaction"("userId", "recipientAccountHash");