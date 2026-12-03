import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { buildZipArchive, crc32 } from "./zip";

test("buildZipArchive produces valid PKZIP entries with intact CRC and round-trip payload", () => {
  const text = Buffer.from('{"manifest_version": 3, "name": "TrustPay AI Guardian"}\n', "utf8");
  const tiny = Buffer.from([1, 2, 3, 4]);
  const archive = buildZipArchive([
    { name: "manifest.json", data: text },
    { name: "icons/icon16.png", data: tiny },
  ]);

  // Verify local header signature & EOCD signature
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  const eocdOffset = archive.length - 22;
  assert.equal(archive.readUInt32LE(eocdOffset), 0x06054b50);
  assert.equal(archive.readUInt16LE(eocdOffset + 10), 2);

  // Extract first entry back using method & size from its local header
  const method = archive.readUInt16LE(8);
  const expectedCrc = archive.readUInt32LE(14);
  const compSize = archive.readUInt32LE(18);
  const nameLen = archive.readUInt16LE(26);
  const name = archive.subarray(30, 30 + nameLen).toString("utf8");
  const payload = archive.subarray(30 + nameLen, 30 + nameLen + compSize);
  const restored = method === 8 ? inflateRawSync(payload) : payload;

  assert.equal(name, "manifest.json");
  assert.equal(crc32(restored), expectedCrc);
  assert.deepEqual(restored, text);
});
