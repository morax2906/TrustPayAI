import { z } from "zod";
import type { Level } from "@/lib/risk/schema";

export const CHANNEL_SOURCES = [
  "chrome_extension",
  "pwa_share",
  "email_inbound",
  "telegram_bot",
  "manual_webhook",
] as const;

export type ChannelSourceValue = (typeof CHANNEL_SOURCES)[number];

export const INBOX_PLATFORMS = ["zalo", "messenger", "gmail", "sms", "web", "other"] as const;
export type InboxPlatform = (typeof INBOX_PLATFORMS)[number];

export const PLATFORM_LABEL: Record<InboxPlatform, string> = {
  zalo: "Zalo Web",
  messenger: "Messenger",
  gmail: "Gmail",
  sms: "SMS",
  web: "Trình duyệt",
  other: "Khác",
};

export const SOURCE_LABEL: Record<ChannelSourceValue, string> = {
  chrome_extension: "Chrome Extension",
  pwa_share: "Chia sẻ PWA",
  email_inbound: "Email chuyển tiếp",
  telegram_bot: "Telegram Bot",
  manual_webhook: "Webhook / Thử nghiệm",
};

export const createChannelSchema = z.object({
  name: z.string().trim().min(1, "Tên kênh không được để trống").max(80),
  source: z.enum(CHANNEL_SOURCES).default("chrome_extension"),
  autoAi: z.boolean().optional().default(false),
});

export const updateChannelSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
  autoAi: z.boolean().optional(),
});

export const ingestRequestSchema = z.object({
  platform: z.enum(INBOX_PLATFORMS).default("web"),
  sender: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(5000),
  source: z.enum(CHANNEL_SOURCES).optional(),
  receivedAt: z.string().datetime({ offset: true }).optional(),
  runAi: z.boolean().optional(),
  refreshTimestamp: z.boolean().optional(),
});

export const ingestBatchRequestSchema = z.object({
  items: z.array(ingestRequestSchema).min(1).max(15),
});

export type CreateChannelInput = z.infer<typeof createChannelSchema>;
export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;
export type IngestRequestInput = z.infer<typeof ingestRequestSchema>;

export type QuickSignalDto = {
  code: string;
  label: string;
};

export type AiSummaryDto = {
  score: number;
  level: Level;
  model: "nova" | "heuristic";
  confidence: number;
  recommendation: string;
  signals: QuickSignalDto[];
  scanId?: string;
};

export type InboxEventDto = {
  id: string;
  source: ChannelSourceValue;
  platform: string;
  senderLabel: string;
  excerpt: string;
  quickScore: number;
  quickLevel: Level;
  quickSignals: QuickSignalDto[];
  aiSummary: AiSummaryDto | null;
  scanId: string | null;
  receivedAt: string;
  readAt: string | null;
};

export type IngestChannelDto = {
  id: string;
  name: string;
  source: ChannelSourceValue;
  lastFour: string;
  active: boolean;
  autoAi: boolean;
  lastSeenAt: string | null;
  createdAt: string;
};

const MAX_EXCERPT_LEN = 160;
const MAX_SENDER_LEN = 80;

/**
 * Masks runs of 4+ digits (OTPs, bank accounts, phone numbers, card numbers) with bullet characters
 * so raw sensitive secrets are never stored in Postgres (Option A: minimal storage).
 */
export function makeInboxExcerpt(content: string): string {
  const collapsed = content.trim().replace(/\s+/g, " ");
  const masked = collapsed.replace(/\d(?:[ .-]?\d){3,}/g, (m) => "•".repeat(m.length));
  return masked.slice(0, MAX_EXCERPT_LEN);
}

/**
 * Normalizes and sanitizes the sender label. Long digit sequences (>= 8 digits, e.g. phone or
 * account numbers) are masked while keeping the last 4 digits for recognition.
 */
export function sanitizeSender(sender: string): string {
  const collapsed = sender.trim().replace(/\s+/g, " ");
  const masked = collapsed.replace(/\d(?:[ .-]?\d){7,}/g, (m) => {
    const digits = m.replace(/\D/g, "");
    return `••••${digits.slice(-4)}`;
  });
  return (masked || "Không rõ").slice(0, MAX_SENDER_LEN);
}
