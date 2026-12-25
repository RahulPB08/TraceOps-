import dotenv from "dotenv";
import { createOrderApp } from "./app.js";
import { attachGracefulShutdown } from "../shared/monitoring.js";

dotenv.config();

const PORT = Number(process.env.ORDER_PORT || 5002);
const { app, monitor } = createOrderApp();

const server = app.listen(PORT, () => {
  process.stdout.write(`[order-service] listening on http://localhost:${PORT}\n`);
});

attachGracefulShutdown(server, monitor, "order-service");
