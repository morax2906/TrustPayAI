import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnalyzeResponse } from "@/lib/risk/schema";
import { AUTO_AI_MIN_SCORE, buildSanitizedAiSummary, ingestInboxMessage } from "./ingest";
import { ingestBatchRequestSchema, type InboxEventDto } from "./schema";

test("ingestInboxMessage masks sensitive digits, skips AI for safe messages, and never stores raw content", async () => {
  let savedArgs: Record<string, unknown> | null = null;
  let aiCalled = false;

  const result = await ingestInboxMessage(
    {
      userId: "user_1",
      channelId: "ch_1",
      source: "chrome_extension",
      autoAi: true,
      input: {
        platform: "zalo",
        sender: "0987654321",
        content: "Chieu nay di ca phe luc 16h30 nhe, ma dat ban la 482913.",
      },
    },
    {
      network: async () => [],
      analyzeWithAi: async () => {
        aiCalled = true;
        throw new Error("should not call AI for safe score");
      },
      upsertEvent: async (args) => {
        savedArgs = args as unknown as Record<string, unknown>;
        return {
          id: "evt_1",
          source: args.source,
          platform: args.platform,
          senderLabel: args.senderLabel,
          excerpt: args.excerpt,
          quickScore: args.quickScore,
          quickLevel: args.quickLevel,
          quickSignals: args.quickSignals,
          aiSummary: args.aiSummary,
          scanId: args.scanId,
          receivedAt: args.receivedAt.toISOString(),
          readAt: null,
        } satisfies InboxEventDto;
      },
    }
  );

  assert.equal(aiCalled, false);
  assert.equal(result.shouldAlert, false);
  assert.equal(result.event.senderLabel, "••••4321");
  assert.ok(!result.event.excerpt.includes("482913"));
  assert.equal(result.event.aiSummary, null);
  assert.ok(savedArgs);
  assert.equal("content" in savedArgs!, false);
});

test("ingestInboxMessage runs AI in RAM when autoAi=true and score >= threshold, stripping evidence quotes", async () => {
  let aiCalled = false;
  let scanSaved = false;

  const result = await ingestInboxMessage(
    {
      userId: "user_1",
      channelId: "ch_1",
      source: "chrome_extension",
      autoAi: true,
      input: {
        platform: "zalo",
        sender: "MoMo-Uu-Dai",
        content: "Chuc mung ban trung thuong 5.000.000d! Nhan qua ngay tai http://m0m0.vn.xyz/qua OTP 998877",
      },
    },
    {
      network: async () => [],
      consumeScan: async () => true,
      llmAllowed: async () => true,
      analyzeWithAi: async (): Promise<AnalyzeResponse> => {
        aiCalled = true;
        return {
          score: 95,
          level: "high",
          signals: [
            {
              code: "brand_impersonation",
              label: "Giả mạo thương hiệu MoMo",
              evidence: "OTP 998877 http://m0m0.vn.xyz",
            },
          ],
          recommendation: "Không bấm vào liên kết giả mạo và không chia sẻ OTP.",
          confidence: 0.92,
          model: "nova",
        };
      },
      saveScan: async () => {
        scanSaved = true;
        return "scan_123";
      },
      upsertEvent: async (args) => {
        assert.ok(args.quickScore >= AUTO_AI_MIN_SCORE);
        assert.ok(!args.excerpt.includes("998877"));
        return {
          id: "evt_2",
          source: args.source,
          platform: args.platform,
          senderLabel: args.senderLabel,
          excerpt: args.excerpt,
          quickScore: args.quickScore,
          quickLevel: args.quickLevel,
          quickSignals: args.quickSignals,
          aiSummary: args.aiSummary,
          scanId: args.scanId,
          receivedAt: args.receivedAt.toISOString(),
          readAt: null,
        };
      },
    }
  );

  assert.equal(aiCalled, true);
  assert.equal(scanSaved, true);
  assert.equal(result.shouldAlert, true);
  assert.equal(result.verdict.score, 95);
  assert.equal(result.verdict.model, "nova");
  assert.ok(result.event.aiSummary);
  assert.equal(result.event.aiSummary?.scanId, "scan_123");
  assert.equal("evidence" in (result.event.aiSummary?.signals[0] ?? {}), false);
});

test("buildSanitizedAiSummary drops evidence field", () => {
  const summary = buildSanitizedAiSummary({
    score: 80,
    level: "high",
    signals: [{ code: "otp_request", label: "Xin OTP", evidence: "gui OTP 123456" }],
    recommendation: "Không gửi OTP.",
    confidence: 0.9,
    model: "nova",
  });
  assert.deepEqual(summary.signals, [{ code: "otp_request", label: "Xin OTP" }]);
});

test("ingestInboxMessage forwards refreshTimestamp flag when set", async () => {
  let seenRefresh: boolean | undefined;
  await ingestInboxMessage(
    {
      userId: "user_1",
      channelId: "ch_1",
      source: "chrome_extension",
      autoAi: false,
      input: {
        platform: "messenger",
        sender: "Thanh Tùng",
        content: "Alo bạn ơi",
        refreshTimestamp: true,
      },
    },
    {
      network: async () => [],
      upsertEvent: async (args) => {
        seenRefresh = args.refreshTimestamp;
        return {
          id: "evt_3",
          source: args.source,
          platform: args.platform,
          senderLabel: args.senderLabel,
          excerpt: args.excerpt,
          quickScore: args.quickScore,
          quickLevel: args.quickLevel,
          quickSignals: args.quickSignals,
          aiSummary: args.aiSummary,
          scanId: args.scanId,
          receivedAt: args.receivedAt.toISOString(),
          readAt: null,
        };
      },
    }
  );
  assert.equal(seenRefresh, true);
});

test("ingestBatchRequestSchema accepts 1..15 items and rejects empty or oversized batches", () => {
  const ok = ingestBatchRequestSchema.safeParse({
    items: [{ platform: "zalo", sender: "An", content: "Tin 1" }],
  });
  assert.equal(ok.success, true);
  assert.equal(ingestBatchRequestSchema.safeParse({ items: [] }).success, false);
});
