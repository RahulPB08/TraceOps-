import dotenv from "dotenv";
import { createPaymentApp } from "./app.js";
import { attachGracefulShutdown } from "../shared/monitoring.js";

dotenv.config();

const PORT = Number(process.env.PAYMENT_PORT || 5004);
const { app, monitor } = createPaymentApp();

const server = app.listen(PORT, () => {
  process.stdout.write(`[payment-service] listening on http://localhost:${PORT}\n`);
});

attachGracefulShutdown(server, monitor, "payment-service");
