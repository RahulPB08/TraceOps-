import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_ROOT = path.resolve(__dirname, "..");

const SERVICES = [
  { name: "inventory-service", script: "inventory-service/server.js" },
  { name: "payment-service", script: "payment-service/server.js" },
  { name: "order-service", script: "order-service/server.js" },
  { name: "api-gateway", script: "gateway/server.js" }
];

const children = SERVICES.map(({ name, script }) => {
  const child = spawn(process.execPath, [script], {
    cwd: DEMO_ROOT,
    env: process.env,
    stdio: "inherit"
  });
  child.on("exit", (code, signal) => {
    if (signal !== "SIGTERM" && signal !== "SIGINT" && code !== 0) {
      process.stderr.write(`[startAll] ${name} exited with code ${code}\n`);
    }
  });
  return child;
});

let stopping = false;
function stopAll(signal) {
  if (stopping) return;
  stopping = true;
  process.stdout.write(`\n[startAll] Stopping all 4 demo services (${signal})...\n`);
  for (const child of children) {
    if (!child.killed) {
      child.kill("SIGTERM");
    }
  }
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on("SIGINT", () => stopAll("SIGINT"));
process.on("SIGTERM", () => stopAll("SIGTERM"));
