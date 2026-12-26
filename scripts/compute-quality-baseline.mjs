// Computes the offline reference (walking only = 0, baseline_roboczy = 100).
//   npm run baseline:quality [-- --period wd_am,wd_pm] [--workers 4]
//     [--walking extract.json[.gz]] [--gtfs data/gtfs/YYYYMMDD.json] [--dry-run 1]
// Use --gtfs-current 1 to regenerate the optional GTFS scale from the cache.
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2), options = {};
for (let i = 0; i < args.length; i += 2) {
  if (!["--period", "--workers", "--walking", "--gtfs", "--gtfs-date", "--gtfs-current", "--dry-run"].includes(args[i]) || !args[i + 1]) throw new Error(`Unknown or missing argument: ${args[i]}`);
  options[args[i].slice(2)] = args[i + 1];
}
const directory = await mkdtemp(join(tmpdir(), "transplan-quality-baseline-"));
try {
  const outfile = join(directory, "baseline.mjs");
  await build({ entryPoints: ["scripts/lib/qualityBaseline.mjs"], outfile, bundle: true, platform: "node", format: "esm",
    external: ["esbuild"], logLevel: "error",
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } });
  const { computeBaseline } = await import(outfile);
  await computeBaseline(options);
} finally { await rm(directory, { recursive: true, force: true }); }
