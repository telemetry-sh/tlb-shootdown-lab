import { simulate } from "./model.mjs";
import { wideEvent } from "./telemetry.mjs";

const shouldSend = process.argv.includes("--send");
const table = process.env.TELEMETRY_SH_TABLE ?? "tlb_shootdown_lab";
const url = process.env.TELEMETRY_SH_LOG_URL ?? "https://api.telemetry.sh/log";
const body = { table, data: wideEvent(await simulate()) };

if (!shouldSend) {
  process.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
  process.stderr.write(
    "dry run only; pass --send with TELEMETRY_SH_API_KEY to ingest this event\n"
  );
  process.exit(0);
}

if (!process.env.TELEMETRY_SH_API_KEY) {
  throw new Error("TELEMETRY_SH_API_KEY is required with --send");
}

const response = await fetch(url, {
  method: "POST",
  headers: {
    authorization: process.env.TELEMETRY_SH_API_KEY,
    "content-type": "application/json"
  },
  body: JSON.stringify(body)
});
if (!response.ok) {
  throw new Error(
    `telemetry.sh ingestion failed (${response.status}): ${await response.text()}`
  );
}
console.log(`sent tlb_shootdown_assessment to telemetry.sh table ${table}`);
