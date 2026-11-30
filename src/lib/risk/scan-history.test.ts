import test from "node:test";
import assert from "node:assert/strict";
import { deleteSelectedScanHistory } from "./scan-history";

const HISTORY = [{ id: "scan-a" }, { id: "scan-b" }, { id: "scan-c" }];

test("deletes only selected scans and preserves an unrelated current report", () => {
  const result = deleteSelectedScanHistory(HISTORY, new Set(["scan-b"]), "scan-a");

  assert.deepEqual(result.items, [{ id: "scan-a" }, { id: "scan-c" }]);
  assert.equal(result.clearsDisplayedResult, false);
});

test("signals when deleting the scan currently displayed", () => {
  const result = deleteSelectedScanHistory(HISTORY, new Set(["scan-a", "scan-b"]), "scan-b");

  assert.deepEqual(result.items, [{ id: "scan-c" }]);
  assert.equal(result.clearsDisplayedResult, true);
});

test("keeps history and the current report when no scans are selected", () => {
  const result = deleteSelectedScanHistory(HISTORY, new Set(), "scan-a");

  assert.deepEqual(result.items, HISTORY);
  assert.equal(result.clearsDisplayedResult, false);
});
