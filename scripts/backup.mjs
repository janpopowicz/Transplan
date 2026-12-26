import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { link, mkdir, mkdtemp, readdir, rename, rm, stat, unlink } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { networkStorage } from "../server/networkStorage.mjs";
import { integerSetting, UUID } from "../server/security.mjs";

process.umask(0o077);
const dataDir = resolve(process.env.TRANSPLAN_DATA_DIR || "data/networks");
const destination = resolve(process.env.TRANSPLAN_BACKUP_DIR || "data/backups");
const days = integerSetting("TRANSPLAN_BACKUP_DAYS", 30, 3650);
if (destination === dataDir || destination.startsWith(dataDir + sep)) throw Error("Separate backup directory required");
if (!(await stat(dataDir)).isDirectory()) throw Error("Missing network directory");
await mkdir(destination, { recursive: true });
const staging = await mkdtemp(join(dataDir, ".snapshot-"));
const target = join(destination, "networks-" + Date.now() + ".tar.gz");
const temp = target + ".partial";
try {
  // Published revisions are immutable. Metadata is atomically replaced.
  // Keep the write lock only until hard links pin a consistent snapshot.
  await networkStorage({ dataDir }).transaction(async ({ check }) => {
    for (const entry of await readdir(dataDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !UUID.test(entry.name)) continue;
      const folder = join(dataDir, entry.name);
      await mkdir(join(staging, entry.name));
      for (const file of await readdir(folder)) {
        if (!/^(?:current|access|[1-9]\d*)\.json$/.test(file)) continue;
        await link(join(folder, file), join(staging, entry.name, file));
      }
    }
    check();
  });
  await promisify(execFile)("tar", ["-czf", temp, "-C", staging, "."]);
  await promisify(execFile)("gzip", ["-t", temp]);
  await rename(temp, target);
  console.log(target);
  for (const name of await readdir(destination)) {
    const match = /^networks-(\d{13})\.tar\.gz$/.exec(name);
    if (match && Number(match[1]) < Date.now() - days * 86400000) await unlink(join(destination, name));
  }
} finally {
  await rm(staging, { recursive: true, force: true });
  await rm(temp, { force: true });
}
