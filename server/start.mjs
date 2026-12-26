import { configuredStorage } from "./networks.mjs";
import { createAppServer } from "./index.mjs";
const port = Number(process.env.PORT ?? 3000), host = process.env.HOST || "127.0.0.1";
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error("Invalid PORT");
const storage = configuredStorage();
const server = createAppServer({ networkOptions: { storage } });
if (process.env.TRANSPLAN_STORAGE_GUARD === "1") {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const result = await storage.cleanup();
      if (result.revisions || result.networks) console.log("Storage cleanup", result);
    } catch (error) { console.error("Storage cleanup failed", error.code || error.name); }
    finally { running = false; }
  }, 300000);
  timer.unref();
}
server.listen(port, host, () => console.log(`Transplan: http://localhost:${server.address().port}`));
