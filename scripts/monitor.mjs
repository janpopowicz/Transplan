import { readFile, statfs, readdir } from "node:fs/promises";
import { join } from "node:path";
const data = process.env.TRANSPLAN_DATA_DIR || "data/networks";
const backup = process.env.TRANSPLAN_BACKUP_DIR || "data/backups";
const checks = {};
for (const path of ["health", "ready"]) {
  const start = Date.now();
  const response = await fetch("http://127.0.0.1:" + (process.env.PORT || 3000) + "/" + path, { signal: AbortSignal.timeout(5000) });
  checks[path] = response.ok;
  checks[path + "Ms"] = Date.now() - start;
}
const disk = await statfs(data);
checks.freeDisk = disk.bavail / disk.blocks;
const budget = JSON.parse(await readFile(join(data, ".budget.json"), "utf8").catch(e => {
  if (e.code !== "ENOENT") throw e;
  return '{"bytes":0,"networks":0}';
}));
checks.storage = budget.bytes / Number(process.env.TRANSPLAN_MAX_STORAGE_BYTES || 1073741824);
checks.networks = budget.networks / Number(process.env.TRANSPLAN_MAX_NETWORKS || 1000);
checks.recentBackup = (await readdir(backup)).some(name => {
  const match = /^networks-(\d{13})\.tar\.gz$/.exec(name);
  return match && Date.now() - Number(match[1]) < 36 * 3600000;
});
console.log(JSON.stringify(checks));
if (!checks.health || !checks.ready || !checks.recentBackup || checks.freeDisk <= .20 || checks.storage >= .80 || checks.networks >= .85) process.exitCode = 1;
