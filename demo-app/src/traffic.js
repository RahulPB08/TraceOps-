import dotenv from "dotenv";

dotenv.config();

const BASE_URL = process.env.DEMO_BASE_URL || "http://localhost:5001";
const args = process.argv.slice(2);

function getArgValue(flag, positionalIndex, fallback) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    const num = Number(args[idx + 1]);
    if (Number.isFinite(num) && num > 0) return num;
  }

  // Support positional args when npm consumes --flag options through workspace scripts.
  const positional = args.filter((arg) => !arg.startsWith("--"));
  if (positional[positionalIndex] !== undefined) {
    const num = Number(positional[positionalIndex]);
    if (Number.isFinite(num) && num > 0) return num;
  }

  return fallback;
}

const TOTAL_REQUESTS = getArgValue("--count", 0, 30);
const INTERVAL_MS = getArgValue("--interval", 1, 250);

const REQUEST_SCENARIOS = [
  { weight: 30, label: "GET /api/products", method: "GET", path: "/api/products" },
  { weight: 20, label: "GET /api/products/:id (200)", method: "GET", path: "/api/products/101" },
  { weight: 10, label: "GET /api/products/:id (200)", method: "GET", path: "/api/products/102" },
  { weight: 10, label: "GET /api/products/:id (404)", method: "GET", path: "/api/products/999" },
  {
    weight: 12,
    label: "POST /api/orders (201)",
    method: "POST",
    path: "/api/orders",
    body: { productId: "101", quantity: 2 }
  },
  {
    weight: 5,
    label: "POST /api/orders (400)",
    method: "POST",
    path: "/api/orders",
    body: { productId: "101", quantity: -1 }
  },
  { weight: 8, label: "GET /api/slow", method: "GET", path: "/api/slow" },
  { weight: 5, label: "GET /api/failure (500)", method: "GET", path: "/api/failure" }
];

function pickScenario() {
  const totalWeight = REQUEST_SCENARIOS.reduce((sum, s) => sum + s.weight, 0);
  let r = Math.random() * totalWeight;
  for (const scenario of REQUEST_SCENARIOS) {
    r -= scenario.weight;
    if (r <= 0) return scenario;
  }
  return REQUEST_SCENARIOS[0];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTraffic() {
  process.stdout.write(
    `[DEMO TRAFFIC GENERATOR] Sending ${TOTAL_REQUESTS} synthetic demo requests to ${BASE_URL}\n`
  );

  let okCount = 0;
  let clientErrCount = 0;
  let serverErrCount = 0;

  for (let i = 1; i <= TOTAL_REQUESTS; i += 1) {
    const scenario = pickScenario();
    const start = Date.now();

    try {
      const res = await fetch(`${BASE_URL}${scenario.path}`, {
        method: scenario.method,
        headers: scenario.body ? { "Content-Type": "application/json" } : undefined,
        body: scenario.body ? JSON.stringify(scenario.body) : undefined
      });
      const elapsed = Date.now() - start;

      if (res.status >= 500) serverErrCount += 1;
      else if (res.status >= 400) clientErrCount += 1;
      else okCount += 1;

      process.stdout.write(
        `[${i}/${TOTAL_REQUESTS}] ${scenario.label} -> ${res.status} (${elapsed}ms)\n`
      );
    } catch (err) {
      process.stderr.write(
        `[${i}/${TOTAL_REQUESTS}] ${scenario.label} -> ERROR (${err.message})\n`
      );
    }

    if (i < TOTAL_REQUESTS) {
      await sleep(INTERVAL_MS);
    }
  }

  process.stdout.write(
    `[DEMO TRAFFIC COMPLETE] 2xx=${okCount}, 4xx=${clientErrCount}, 5xx=${serverErrCount}\n`
  );
}

runTraffic();
