import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { analyze } from "./analyze";
import { handleScan, isDatabaseError, type ScanDeps } from "./scan-request";
import type { AnalyzeRequest, AnalyzeResponse } from "./schema";
import { fakeModel } from "./v2-test-utils";

const GOOD = { type: "message", content: "Chiều nay đi cà phê nhé" };
const SECRET_TEXT = "mật-khẩu-bí-mật-của-người-dùng-12345";

/** A database error as Prisma reports a dropped connection. */
const dbError = (code = "P1001") =>
  new Prisma.PrismaClientKnownRequestError("Can't reach database server at host:6543 SECRET_HOST", { code, clientVersion: "test" });

function deps(over: Partial<ScanDeps> = {}) {
  const calls = { consume: 0, allow: 0, run: 0, noDb: 0, runOpts: [] as Array<{ allowLlm: boolean }> };
  const logs: Array<[string, string, string]> = [];
  const model = fakeModel({});
  const d: ScanDeps = {
    consumeScan: async () => {
      calls.consume++;
      return true;
    },
    llmAllowed: async () => {
      calls.allow++;
      return true;
    },
    runScan: async (_u, req: AnalyzeRequest, opts) => {
      calls.run++;
      calls.runOpts.push(opts);
      return analyze(req, { allowLlm: false });
    },
    scanWithoutDatabase: async (req: AnalyzeRequest): Promise<AnalyzeResponse> => {
      calls.noDb++;
      return analyze(req, { allowLlm: false, send: model.send });
    },
    log: (e, n, c) => void logs.push([e, n, c]),
    ...over,
  };
  return { d, calls, logs, model };
}

// ---- First attempt fails, retry succeeds -------------------------------------------------------------------

test("first attempt: a database failure on the quota write still returns a result, not 500", async () => {
  const { d, calls, logs } = deps({
    consumeScan: async () => {
      throw dbError("P1001");
    },
  });
  const r = await handleScan("u1", GOOD, d);
  assert.equal(r.status, 200);
  const body = r.body as AnalyzeResponse;
  assert.equal(body.model, "heuristic");
  assert.equal("scanId" in body, false, "a degraded scan is not saved");
  assert.equal(calls.run, 0, "the normal pipeline (database lookups, history) is skipped");
  assert.equal(calls.noDb, 1);
  assert.equal(calls.allow, 0, "no model budget check, so no model call");
  assert.deepEqual(logs, [["scan_quota_unavailable", "PrismaClientKnownRequestError", "P1001"]]);
});

test("retry after that failure takes the normal path and counts exactly one scan", async () => {
  let attempt = 0;
  const { d, calls } = deps({
    consumeScan: async () => {
      attempt++;
      if (attempt === 1) throw dbError("P2024");
      return true;
    },
  });
  const first = await handleScan("u1", GOOD, d);
  const second = await handleScan("u1", GOOD, d);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(attempt, 2, "one quota write per request, no hidden retry");
  assert.equal(calls.noDb, 1);
  assert.equal(calls.run, 1);
  assert.deepEqual(calls.runOpts, [{ allowLlm: true }]);
});

test("a degraded scan never calls the model, even for text that would be routed to it", async () => {
  const { d, model } = deps({
    consumeScan: async () => {
      throw dbError("P1017");
    },
  });
  await handleScan("u1", { type: "message", content: "Cảnh báo: BIDV không bao giờ yêu cầu bạn cung cấp mật khẩu hay mã OTP." }, d);
  assert.equal(model.calls(), 0);
});

test("connection errors that Prisma reports with errorCode are logged with that code", async () => {
  const err = new Prisma.PrismaClientInitializationError("Can't reach database", "test", "P1001");
  const { d, logs } = deps({
    consumeScan: async () => {
      throw err;
    },
  });
  await handleScan("u1", GOOD, d);
  assert.deepEqual(logs, [["scan_quota_unavailable", "PrismaClientInitializationError", "P1001"]]);
});

// ---- What must not change ----------------------------------------------------------------------------------

test("the daily limit still returns 429 and is not confused with a database failure", async () => {
  const { d, calls } = deps({ consumeScan: async () => false });
  const r = await handleScan("u1", GOOD, d);
  assert.equal(r.status, 429);
  assert.deepEqual(r.body, { error: "rate_limited" });
  assert.equal(calls.run + calls.noDb, 0);
});

test("an error that is not a database error is still a 500 and nothing is scanned", async () => {
  const { d, calls, logs } = deps({
    consumeScan: async () => {
      throw new TypeError(`bug with ${SECRET_TEXT}`);
    },
  });
  const r = await handleScan("u1", GOOD, d);
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { error: "server_error" });
  assert.equal(calls.run + calls.noDb, 0);
  assert.deepEqual(logs, [["analyze_failed", "TypeError", ""]]);
});

test("invalid input is refused before the quota is touched", async () => {
  const { d, calls } = deps();
  const r = await handleScan("u1", { type: "message", content: "" }, d);
  assert.equal(r.status, 400);
  assert.equal(calls.consume, 0);
});

test("a normal request counts once, checks the model budget and runs the pipeline", async () => {
  const { d, calls } = deps();
  const r = await handleScan("u1", GOOD, d);
  assert.equal(r.status, 200);
  assert.deepEqual([calls.consume, calls.allow, calls.run, calls.noDb], [1, 1, 1, 0]);
  assert.deepEqual(calls.runOpts, [{ allowLlm: true }]);
});

test("a failing budget check keeps the scan on the rules (existing behaviour)", async () => {
  const { d, calls } = deps({
    llmAllowed: async () => {
      throw dbError("P1001");
    },
  });
  await handleScan("u1", GOOD, d);
  assert.deepEqual(calls.runOpts, [{ allowLlm: false }]);
});

test("a failure after the quota was counted is a 500 with a fixed log, as before", async () => {
  const { d, logs } = deps({
    runScan: async () => {
      throw new Error(`boom ${SECRET_TEXT}`);
    },
  });
  const r = await handleScan("u1", GOOD, d);
  assert.equal(r.status, 500);
  assert.deepEqual(logs, [["analyze_failed", "Error", ""]]);
});

// ---- Logging safety ----------------------------------------------------------------------------------------

test("logs hold only fixed fields: no message text, no host, no user content", async () => {
  const { d, logs } = deps({
    consumeScan: async () => {
      throw dbError("P1001");
    },
  });
  await handleScan("u1", { type: "message", content: SECRET_TEXT }, d);
  const flat = JSON.stringify(logs);
  assert.equal(flat.includes(SECRET_TEXT), false);
  assert.equal(flat.includes("SECRET_HOST"), false);
  assert.equal(flat.includes("6543"), false);
});

test("isDatabaseError recognises Prisma database errors only", () => {
  assert.equal(isDatabaseError(dbError()), true);
  assert.equal(isDatabaseError(new Prisma.PrismaClientInitializationError("x", "test")), true);
  assert.equal(isDatabaseError(new TypeError("x")), false);
  assert.equal(isDatabaseError(new Prisma.PrismaClientValidationError("bad query", { clientVersion: "test" })), false);
  assert.equal(isDatabaseError(null), false);
});
