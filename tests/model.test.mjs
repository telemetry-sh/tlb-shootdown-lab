import assert from "node:assert/strict";
import test from "node:test";
import { normalizeScenario, simulate } from "../src/model.mjs";
import { wideEvent } from "../src/telemetry.mjs";

test("page-by-page invalidation fans one mutation out across CPUs", async () => {
  const report = await simulate();
  assert.equal(report.result.id, "precise_invlpg");
  assert.equal(report.result.flush_rounds, 400_000);
  assert.equal(report.result.remote_ipis, 12_400_000);
  assert.equal(report.result.remote_ipis_per_second, 1_240_000);
  assert.equal(report.result.shootdown_cpu_percent, 24);
  assert.equal(report.result.success_rate_percent, 100);
});

test("full flush trades interrupt rounds for collateral refill work", async () => {
  const report = await simulate({ strategy: "full_flush" });
  assert.equal(report.result.flush_rounds, 50_000);
  assert.equal(report.result.collateral_translations, 102_400_000);
  assert.equal(report.result.refill_work_per_second, 1_280_000);
  assert.equal(report.finding.status, "collateral refill");
});

test("batching bounds staleness and collapses remote fanout", async () => {
  const report = await simulate({
    strategy: "batched_range",
    batch_window_ms: 50
  });
  assert.equal(report.result.flush_rounds, 200);
  assert.equal(report.result.remote_ipis_per_second, 620);
  assert.equal(report.result.max_stale_window_us, 50_000);
  assert.ok(report.result.p99_latency_us > report.scenario.base_request_latency_us);
});

test("CPU scoping limits participants and reports memory cost", async () => {
  const report = await simulate({ strategy: "cpu_scoped", cores: 64 });
  assert.equal(report.result.active_cpus, 16);
  assert.equal(report.result.duplicated_mapping_kib, 512);
  assert.equal(report.result.success_rate_percent, 100);
});

test("native runtime proof identifies the Assembly model", async () => {
  const proof = (await simulate()).runtime_proof;
  assert.match(proof.architecture, /^(aarch64|x86_64)$/);
  assert.match(proof.model_source, /model_(aarch64|x86_64)\.S$/);
  assert.equal(proof.sha256.length, 64);
  assert.equal(proof.output_registers, 12);
});

test("validation rejects unsupported values and policies", () => {
  assert.throws(() => normalizeScenario({ cores: 1 }), /cores/);
  assert.throws(
    () => normalizeScenario({ pages_per_change: 5000 }),
    /pages_per_change/
  );
  assert.throws(
    () => normalizeScenario({ strategy: "ignore_it" }),
    /strategy/
  );
});

test("wide event preserves machine and application signals", async () => {
  const event = wideEvent(await simulate());
  assert.equal(event.event_name, "tlb_shootdown_assessment");
  assert.equal(event.request_success_percent, 100);
  assert.equal(event.remote_ipis_per_second, 1_240_000);
  assert.equal(event.severity, "warn");
  assert.match(event.model_sha256, /^[a-f0-9]{64}$/);
});
