import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { buildZipArchive, type ZipEntryInput } from "@/lib/inbox/zip";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const EXTENSION_ROOT = path.join(process.cwd(), "extensions", "chrome-guardian");
const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db"]);

async function collectExtensionFiles(dir: string, prefix = ""): Promise<ZipEntryInput[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const out: ZipEntryInput[] = [];

  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name) || entry.name.startsWith(".")) continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...(await collectExtensionFiles(fullPath, relPath)));
    } else if (entry.isFile()) {
      out.push({ name: relPath, data: await fs.readFile(fullPath) });
    }
  }
  return out;
}

export async function GET() {
  try {
    const files = await collectExtensionFiles(EXTENSION_ROOT);
    if (files.length === 0) {
      return NextResponse.json({ error: "extension_not_found" }, { status: 404 });
    }

    const zipBuffer = buildZipArchive(files);
    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": 'attachment; filename="trustpay-ai-guardian-extension.zip"',
        "content-length": String(zipBuffer.length),
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "extension_pack_failed" }, { status: 500 });
  }
}
