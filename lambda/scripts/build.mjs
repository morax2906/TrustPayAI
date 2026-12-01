// Bundles src/index.ts and every dependency (including the AWS SDK) into dist/index.mjs.
// The SDK is bundled on purpose: the SDK version that Lambda ships in its runtime is not pinned
// to ours, and the tests run against the version in package.json.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { statSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [join(root, "src/index.ts")],
  outfile: join(root, "dist/index.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "none",
  // Some bundled dependencies still call require(); this keeps them working inside an ES module.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "info",
});

const kb = (statSync(join(root, "dist/index.mjs")).size / 1024).toFixed(0);
console.log(`dist/index.mjs ${kb} KB`);
