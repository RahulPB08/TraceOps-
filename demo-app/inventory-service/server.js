import dotenv from "dotenv";
import { createInventoryApp } from "./app.js";
import { attachGracefulShutdown } from "../shared/monitoring.js";

dotenv.config();

const PORT = Number(process.env.INVENTORY_PORT || 5003);
const { app, monitor } = createInventoryApp();

const server = app.listen(PORT, () => {
  process.stdout.write(`[inventory-service] listening on http://localhost:${PORT}\n`);
});

attachGracefulShutdown(server, monitor, "inventory-service");
