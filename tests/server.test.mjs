import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createLabServer } from "../src/server.mjs";

async function withServer(run) {
  const server = createLabServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
}

test("serves health and the interactive shell", async () => {
  await withServer(async (origin) => {
    const health = await fetch(`${origin}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).lab, "tlb-shootdown-lab");

    const page = await fetch(origin);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Your requests succeed/);
  });
});

test("POST simulation executes a selected native strategy", async () => {
  await withServer(async (origin) => {
    const response = await fetch(`${origin}/api/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        strategy: "cpu_scoped",
        cores: 48,
        pages_per_change: 16
      })
    });
    const report = await response.json();
    assert.equal(response.status, 200);
    assert.equal(report.result.id, "cpu_scoped");
    assert.equal(report.result.active_cpus, 12);
    assert.equal(report.result.duplicated_mapping_kib, 768);
  });
});

test("invalid query input is a client error", async () => {
  await withServer(async (origin) => {
    const response = await fetch(`${origin}/api/simulate?cores=0`);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /cores/);
  });
});
