import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { FROZEN_HASH, referenceFiles } from "../server/reference.mjs";
const source = process.argv[2] ?? "data/overpass/60868f48d226d284f63d4a239782dd31aade8eb01507bc513b7beb83301aaa8d.json.gz";
const target = "data/reference/walking.json.gz";
async function verify(file, expected) {
  const bytes = await readFile(file);
  if (createHash("sha256").update(bytes).digest("hex") !== expected) throw Error("Niezgodna referencja: " + file);
  return bytes;
}
for (const [file, hash] of Object.entries(referenceFiles)) await verify(file, hash);
if (process.argv[2] !== "--check-build") {
  const bytes = await verify(source, FROZEN_HASH);
  await mkdir("data/reference", { recursive: true });
  try { await writeFile(target, bytes, { flag: "wx", mode: 0o444 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  await verify(target, FROZEN_HASH);
  console.log("TRANSPLAN_FROZEN_WALKING=" + target);
}
