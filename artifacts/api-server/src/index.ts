import "dotenv/config";
import fs from "fs";
import https from "https";
import app from "./app";
import { logger } from "./lib/logger";
import { startUptimeWorker } from "./services/uptimeMonitorService.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

function onListening() {
  logger.info({ port }, "Server listening");
  startUptimeWorker(30_000);
}

// Optional HTTPS listener for externally reachable authenticated agent
// ingestion (POST /api/telemetry/agent). Enabled only when HTTPS_PORT and
// TLS_KEY_PATH/TLS_CERT_PATH are configured; HTTP on PORT always runs.
const httpsPortRaw = process.env["HTTPS_PORT"];
const tlsKeyPath = process.env["TLS_KEY_PATH"];
const tlsCertPath = process.env["TLS_CERT_PATH"];
if (httpsPortRaw && tlsKeyPath && tlsCertPath) {
  const httpsPort = Number(httpsPortRaw);
  if (!Number.isNaN(httpsPort) && httpsPort > 0) {
    const server = https.createServer(
      { key: fs.readFileSync(tlsKeyPath), cert: fs.readFileSync(tlsCertPath) },
      app
    );
    server.listen(httpsPort, () => {
      logger.info({ httpsPort }, "HTTPS telemetry ingestion listening");
    });
  }
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  onListening();
});
