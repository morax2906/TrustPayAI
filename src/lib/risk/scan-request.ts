import { analyze } from "./analyze";
import { networkSignals } from "./network";
import { runScan } from "./pipeline";
import { analyzeRequestSchema, type AnalyzeResponse, type AnalyzeRequest, type WeightedSignal } from "./schema";
import { consumeScan, llmAllowed } from "./usage";

/**
 * Core of POST /api/analyze after the session check: validate, count the scan against the daily limit, run it.
 * It lives here, not in the route, so the failure paths can be tested without Next.js or a database.
 *
 * The daily-limit write is the only database step that can stop a scan. When it fails because the database is
 * unavailable, the scan is not refused: the rules need no database, so the user still gets a result. That result
 * is rules only (no model call, so no model cost), is not counted, and is not saved. The route never retries by itself.
 */

export type ScanResult = { status: number; body: unknown };

export type ScanDeps = {
  consumeScan: (userId: string) => Promise<boolean>;
  llmAllowed: () => Promise<boolean>;
  runScan: (userId: string, req: AnalyzeRequest, opts: { allowLlm: boolean }) => Promise<AnalyzeResponse>;
  /** Rules-only scan that does not touch the database. */
  scanWithoutDatabase: (req: AnalyzeRequest) => Promise<AnalyzeResponse>;
  /** Fixed codes only: an event name, an error class name and a Prisma code. Never user content. */
  log: (event: string, name: string, code: string) => void;
};

const DB_ERROR_NAMES = new Set([
  "PrismaClientKnownRequestError",
  "PrismaClientInitializationError",
  "PrismaClientUnknownRequestError",
  "PrismaClientRustPanicError",
]);

/** The database could not do the work (connection, pool, timeout, transaction). A bug in our own query is not one. */
export function isDatabaseError(err: unknown): boolean {
  return typeof err === "object" && err !== null && DB_ERROR_NAMES.has((err as { name?: string }).name ?? "");
}

function describe(err: unknown): { name: string; code: string } {
  // Prisma puts the code in `code`, or in `errorCode` for initialization (connection) errors.
  const e = (err ?? {}) as { name?: unknown; code?: unknown; errorCode?: unknown };
  const name = typeof e.name === "string" && /^[A-Za-z]{1,60}$/.test(e.name) ? e.name : "unknown";
  const raw = typeof e.code === "string" ? e.code : e.errorCode;
  const code = typeof raw === "string" && /^[A-Z]\d{4}$/.test(raw) ? raw : "";
  return { name, code };
}

const defaultDeps: ScanDeps = {
  consumeScan,
  llmAllowed,
  runScan,
  scanWithoutDatabase: async (req) => {
    const extraSignals = await networkSignals(req).catch((): WeightedSignal[] => []);
    return analyze(req, { allowLlm: false, extraSignals });
  },
  log: (event, name, code) => console.error(event, name, code),
};

export async function handleScan(userId: string, body: unknown, deps: ScanDeps = defaultDeps): Promise<ScanResult> {
  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "invalid_input" } };
  const req = parsed.data;

  try {
    let counted: boolean;
    try {
      counted = await deps.consumeScan(userId);
    } catch (err) {
      if (!isDatabaseError(err)) throw err;
      const { name, code } = describe(err);
      deps.log("scan_quota_unavailable", name, code);
      return { status: 200, body: await deps.scanWithoutDatabase(req) };
    }
    if (!counted) return { status: 429, body: { error: "rate_limited" } };

    // If the budget check itself fails, stay on heuristics rather than risk uncapped spend.
    const allowLlm = await deps.llmAllowed().catch(() => false);
    return { status: 200, body: await deps.runScan(userId, req, { allowLlm }) };
  } catch (err) {
    const { name, code } = describe(err);
    deps.log("analyze_failed", name, code);
    return { status: 500, body: { error: "server_error" } };
  }
}
