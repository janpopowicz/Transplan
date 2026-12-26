import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const proposal = JSON.parse(await readFile("Optymalizacja/baseline_roboczy.json", "utf8"));
const dir = await mkdtemp(join(tmpdir(), "transplan-frozen-"));
const child = spawn(process.execPath, ["dist-server/index.mjs"], { env: {
  ...process.env, HOST: "127.0.0.1", PORT: "0", TRANSPLAN_DATA_DIR: dir,
  TRANSPLAN_QUALITY: "1", TRANSPLAN_QUALITY_WORKERS: "2",
  TRANSPLAN_FROZEN_WALKING: resolve("data/reference/walking.json.gz"),
}, stdio: ["ignore", "pipe", "inherit"] });
try {
  const [message] = await once(child.stdout, "data", { signal: AbortSignal.timeout(10000) });
  const url = "http://127.0.0.1:" + /localhost:(\d+)/.exec(message)[1] + "/api/network-quality";
  const request = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proposal, period: "wd_am", scale: "proposal" }) });
  assert.equal(request.status, 202);
  let job = await request.json();
  while (job.status === "running") {
    await wait(2000);
    job = await (await fetch(url + "/" + job.id)).json();
  }
  assert.equal(job.status, "done");
  const { period, scoreKm2, normalization } = job.result;
  console.log({ period, scoreKm2, normalization });
  assert.equal(normalization.baselineDataMatch, true);
  assert.ok(Math.abs(normalization.score - 100) < .001);
} finally {
  if (child.exitCode === null && !child.signalCode) { const exit = once(child, "exit"); child.kill(); await exit; }
  await rm(dir, { recursive: true, force: true });
}
