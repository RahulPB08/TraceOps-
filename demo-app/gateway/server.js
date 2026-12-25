import dotenv from "dotenv";
import { createGatewayApp } from "./app.js";
import { attachGracefulShutdown } from "../shared/monitoring.js";

dotenv.config();

const PORT = Number(process.env.GATEWAY_PORT || 5001);
const { app, monitor } = createGatewayApp();

const server = app.listen(PORT, () => {
  process.stdout.write(`[api-gateway] listening on http://localhost:${PORT}\n`);
});

attachGracefulShutdown(server, monitor, "api-gateway");
