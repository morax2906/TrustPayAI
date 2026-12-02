import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import type {
  ChannelSourceValue,
  CreateChannelInput,
  IngestChannelDto,
  UpdateChannelInput,
} from "./schema";

export const TOKEN_PREFIX = "tp_live_";
export const MAX_CHANNELS_PER_USER = 10;

export class ChannelLimitError extends Error {
  constructor() {
    super("channel_limit");
    this.name = "ChannelLimitError";
  }
}

export type GeneratedChannelToken = {
  plain: string;
  tokenHash: string;
  lastFour: string;
};

/** Generates a bearer token `tp_live_<48 hex chars>` and its SHA-256 hash. */
export function generateChannelToken(): GeneratedChannelToken {
  const secret = randomBytes(24).toString("hex");
  const plain = `${TOKEN_PREFIX}${secret}`;
  return {
    plain,
    tokenHash: hashChannelToken(plain),
    lastFour: secret.slice(-4),
  };
}

/** Hashes a channel token with SHA-256 for storage and constant-time lookup. */
export function hashChannelToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Extracts a `tp_live_...` token from an HTTP Authorization header, or null if absent/malformed. */
export function parseBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1];
  if (!token.startsWith(TOKEN_PREFIX) || token.length < TOKEN_PREFIX.length + 16) {
    return null;
  }
  return token;
}

function toDto(row: {
  id: string;
  name: string;
  source: ChannelSourceValue;
  lastFour: string;
  active: boolean;
  autoAi: boolean;
  lastSeenAt: Date | null;
  createdAt: Date;
}): IngestChannelDto {
  return {
    id: row.id,
    name: row.name,
    source: row.source,
    lastFour: row.lastFour,
    active: row.active,
    autoAi: row.autoAi,
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listChannels(userId: string): Promise<IngestChannelDto[]> {
  const rows = await db.ingestChannel.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      source: true,
      lastFour: true,
      active: true,
      autoAi: true,
      lastSeenAt: true,
      createdAt: true,
    },
  });
  return rows.map(toDto);
}

export async function createChannel(
  userId: string,
  input: CreateChannelInput
): Promise<{ channel: IngestChannelDto; token: string }> {
  const count = await db.ingestChannel.count({ where: { userId } });
  if (count >= MAX_CHANNELS_PER_USER) {
    throw new ChannelLimitError();
  }
  const generated = generateChannelToken();
  const row = await db.ingestChannel.create({
    data: {
      userId,
      name: input.name,
      source: input.source,
      tokenHash: generated.tokenHash,
      lastFour: generated.lastFour,
      autoAi: Boolean(input.autoAi),
    },
    select: {
      id: true,
      name: true,
      source: true,
      lastFour: true,
      active: true,
      autoAi: true,
      lastSeenAt: true,
      createdAt: true,
    },
  });
  return { channel: toDto(row), token: generated.plain };
}

export async function updateChannel(
  userId: string,
  channelId: string,
  patch: UpdateChannelInput
): Promise<IngestChannelDto | null> {
  const existing = await db.ingestChannel.findFirst({
    where: { id: channelId, userId },
    select: { id: true },
  });
  if (!existing) return null;
  const row = await db.ingestChannel.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      ...(patch.autoAi !== undefined ? { autoAi: patch.autoAi } : {}),
    },
    select: {
      id: true,
      name: true,
      source: true,
      lastFour: true,
      active: true,
      autoAi: true,
      lastSeenAt: true,
      createdAt: true,
    },
  });
  return toDto(row);
}

export async function deleteChannel(userId: string, channelId: string): Promise<boolean> {
  const res = await db.ingestChannel.deleteMany({ where: { id: channelId, userId } });
  return res.count > 0;
}

export type AuthenticatedChannel = {
  userId: string;
  channelId: string;
  source: ChannelSourceValue;
  autoAi: boolean;
};

/** Validates a Bearer `tp_live_...` header and updates `lastSeenAt` best-effort. */
export async function authenticateChannelToken(
  authHeader: string | null
): Promise<AuthenticatedChannel | null> {
  const token = parseBearerToken(authHeader);
  if (!token) return null;
  const tokenHash = hashChannelToken(token);
  const row = await db.ingestChannel.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, source: true, active: true, autoAi: true },
  });
  if (!row || !row.active) return null;
  // Best-effort heartbeat update; never block message ingestion if it fails.
  await db.ingestChannel
    .update({
      where: { id: row.id },
      data: { lastSeenAt: new Date() },
    })
    .catch(() => undefined);
  return {
    userId: row.userId,
    channelId: row.id,
    source: row.source,
    autoAi: row.autoAi,
  };
}
