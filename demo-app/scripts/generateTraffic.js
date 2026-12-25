import dotenv from "dotenv";

dotenv.config();

const GATEWAY_URL =
  process.env.GATEWAY_URL || `http://localhost:${process.env.GATEWAY_PORT || 5001}`;

const SCENARIOS = [
  {
    name: "Successful sequential order",
    body: { productId: "P101", quantity: 1, amount: 49.99, scenario: "success", parallel: false }
  },
  {
    name: "Successful parallel downstream calls",
    body: { productId: "P102", quantity: 2, amount: 89.5, scenario: "success", parallel: true }
  },
  {
    name: "Slow inventory operation",
    body: {
      productId: "P101",
      quantity: 1,
      amount: 49.99,
      scenario: "slow-inventory",
      parallel: false
    }
  },
  {
    name: "Inventory service failure",
    body: {
      productId: "P101",
      quantity: 1,
      amount: 49.99,
      scenario: "inventory-fail",
      parallel: false
    }
  },
  {
    name: "Payment service failure",
    body: {
      productId: "P103",
      quantity: 1,
      amount: 120.0,
      scenario: "payment-fail",
      parallel: false
    }
  },
  {
    name: "Downstream timeout",
    body: {
      productId: "P101",
      quantity: 1,
      amount: 49.99,
      scenario: "timeout",
      parallel: false
    }
  }
];

async function sendCheckout(label, body) {
  const start = Date.now();
  try {
    const res = await fetch(`${GATEWAY_URL}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const elapsed = Date.now() - start;
    process.stdout.write(`[DEMO TRACE] ${label} -> HTTP ${res.status} (${elapsed}ms)\n`);
  } catch (err) {
    process.stderr.write(`[DEMO TRACE] ${label} -> ERROR (${err.message})\n`);
  }
}

async function run() {
  process.stdout.write(
    `[MULTI-SERVICE DEMO TRAFFIC] Sending scenarios to ${GATEWAY_URL}/api/checkout\n`
  );

  for (const scenario of SCENARIOS) {
    await sendCheckout(scenario.name, scenario.body);
  }

  // Concurrent requests to verify AsyncLocalStorage isolation across parallel traces.
  process.stdout.write("[MULTI-SERVICE DEMO TRAFFIC] Sending 4 concurrent orders...\n");
  await Promise.all([
    sendCheckout("Concurrent #1 (success)", {
      productId: "P101",
      quantity: 1,
      amount: 19.99,
      scenario: "success",
      parallel: true
    }),
    sendCheckout("Concurrent #2 (slow-inventory)", {
      productId: "P102",
      quantity: 1,
      amount: 29.99,
      scenario: "slow-inventory",
      parallel: false
    }),
    sendCheckout("Concurrent #3 (payment-fail)", {
      productId: "P103",
      quantity: 1,
      amount: 39.99,
      scenario: "payment-fail",
      parallel: false
    }),
    sendCheckout("Concurrent #4 (success)", {
      productId: "P103",
      quantity: 2,
      amount: 59.99,
      scenario: "success",
      parallel: false
    })
  ]);

  process.stdout.write("[MULTI-SERVICE DEMO TRAFFIC COMPLETE]\n");
}

run();
