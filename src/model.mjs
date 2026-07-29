import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const executeFile = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const binary = path.join(root, "bin", "tlb-model");

export const DEFAULTS = Object.freeze({
  cores: 32,
  mapping_changes_per_second: 5000,
  pages_per_change: 8,
  window_seconds: 10,
  base_request_latency_us: 120,
  requests_per_second: 200000,
  batch_window_ms: 20,
  strategy: "precise_invlpg"
});

export const STRATEGIES = Object.freeze([
  {
    id: "precise_invlpg",
    ordinal: 0,
    label: "page-by-page",
    instruction: "INVLPG",
    description: "Invalidate each changed page precisely on every active CPU."
  },
  {
    id: "full_flush",
    ordinal: 1,
    label: "full TLB flush",
    instruction: "CR3 / ASID",
    description: "Use fewer rounds, but evict unrelated translations that must refill."
  },
  {
    id: "batched_range",
    ordinal: 2,
    label: "batched range",
    instruction: "FLUSH RANGE",
    description: "Coalesce mapping changes, accepting a bounded stale-translation window."
  },
  {
    id: "cpu_scoped",
    ordinal: 3,
    label: "CPU-scoped map",
    instruction: "MM CPU MASK",
    description: "Keep the address space on one worker cohort to shrink remote fanout."
  }
]);

const fieldNames = [
  "flush_rounds",
  "active_cpus",
  "remote_ipis",
  "pages_invalidated",
  "collateral_translations",
  "shootdown_wall_us",
  "remote_cpu_stall_us",
  "refill_work_units",
  "max_stale_window_us",
  "duplicated_mapping_kib",
  "total_requests",
  "base_request_latency_us"
];

const ranges = {
  cores: [2, 256],
  mapping_changes_per_second: [1, 100_000],
  pages_per_change: [1, 1024],
  window_seconds: [1, 60],
  base_request_latency_us: [1, 100_000],
  requests_per_second: [1, 1_000_000],
  batch_window_ms: [1, 10_000]
};

function integer(value, fallback, name) {
  const parsed = Number(value ?? fallback);
  const [minimum, maximum] = ranges[name];
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new RangeError(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return parsed;
}

export function normalizeScenario(input = {}) {
  const scenario = {};
  for (const name of Object.keys(ranges)) {
    scenario[name] = integer(input[name], DEFAULTS[name], name);
  }
  scenario.strategy = input.strategy ?? DEFAULTS.strategy;
  if (!STRATEGIES.some(({ id }) => id === scenario.strategy)) {
    throw new RangeError(
      `strategy must be one of: ${STRATEGIES.map(({ id }) => id).join(", ")}`
    );
  }
  return scenario;
}

async function nativeResult(scenario, strategy) {
  const args = [
    scenario.cores,
    scenario.mapping_changes_per_second,
    scenario.pages_per_change,
    scenario.window_seconds,
    scenario.base_request_latency_us,
    scenario.requests_per_second,
    scenario.batch_window_ms,
    strategy.ordinal
  ].map(String);

  let stdout;
  try {
    ({ stdout } = await executeFile(binary, args, {
      timeout: 5000,
      maxBuffer: 4096
    }));
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("native model is missing; run npm run build");
    }
    throw error;
  }

  const values = stdout.trim().split(",").map(Number);
  if (values.length !== fieldNames.length || values.some((value) => !Number.isSafeInteger(value))) {
    throw new Error("native model returned an invalid result");
  }

  return {
    ...strategy,
    ...Object.fromEntries(fieldNames.map((name, index) => [name, values[index]]))
  };
}

function derive(raw, scenario) {
  const windowUs = scenario.window_seconds * 1_000_000;
  const cpuCapacityUs = scenario.cores * windowUs;
  const refill_cpu_us = Math.ceil(raw.refill_work_units * 0.08);
  const base_cpu_us = raw.total_requests * scenario.base_request_latency_us;
  const cpu_utilization_bps = Math.min(
    10_000,
    Math.floor(
      ((base_cpu_us + raw.remote_cpu_stall_us + refill_cpu_us) * 10_000) /
        cpuCapacityUs
    )
  );
  const shootdown_cpu_bps = Math.min(
    10_000,
    Math.floor((raw.remote_cpu_stall_us * 10_000) / cpuCapacityUs)
  );
  const saturation = Math.max(cpu_utilization_bps, 1);
  const throughput_rps =
    saturation > 9500
      ? Math.floor((scenario.requests_per_second * 9500) / saturation)
      : scenario.requests_per_second;
  const perRoundUs =
    raw.flush_rounds === 0 ? 0 : raw.shootdown_wall_us / raw.flush_rounds;
  const changesPerBatch = Math.max(
    1,
    Math.ceil(
      (scenario.mapping_changes_per_second * scenario.batch_window_ms) / 1000
    )
  );

  let burstPenalty;
  if (raw.id === "precise_invlpg") {
    burstPenalty = perRoundUs * Math.min(scenario.pages_per_change, 64);
  } else if (raw.id === "full_flush") {
    burstPenalty = perRoundUs + scenario.cores * 0.4;
  } else if (raw.id === "batched_range") {
    burstPenalty =
      perRoundUs +
      Math.min(changesPerBatch * scenario.pages_per_change * 0.08, 100_000);
  } else {
    burstPenalty =
      perRoundUs * Math.min(scenario.pages_per_change, 32) * 0.65;
  }

  const p99_latency_us = Math.ceil(
    scenario.base_request_latency_us + burstPenalty
  );
  const affected_requests = Math.min(
    raw.total_requests,
    raw.flush_rounds * Math.max(1, Math.min(raw.active_cpus, 16))
  );

  return {
    ...raw,
    refill_cpu_us,
    cpu_utilization_bps,
    cpu_utilization_percent: cpu_utilization_bps / 100,
    shootdown_cpu_bps,
    shootdown_cpu_percent: shootdown_cpu_bps / 100,
    throughput_rps,
    p99_latency_us,
    affected_requests,
    success_rate_percent: 100,
    remote_ipis_per_second: Math.floor(
      raw.remote_ipis / scenario.window_seconds
    ),
    flush_rounds_per_second: Math.floor(
      raw.flush_rounds / scenario.window_seconds
    ),
    refill_work_per_second: Math.floor(
      raw.refill_work_units / scenario.window_seconds
    )
  };
}

function finding(result, scenario) {
  if (result.id === "precise_invlpg") {
    return {
      status: "shootdown storm",
      headline: `${result.remote_ipis_per_second.toLocaleString()} remote interrupts per second`,
      detail:
        `Every ${scenario.pages_per_change}-page mapping change becomes ${scenario.pages_per_change} invalidation rounds. Request success stays perfect while remote CPUs rendezvous and refill translations.`
    };
  }
  if (result.id === "full_flush") {
    return {
      status: "collateral refill",
      headline: `${result.collateral_translations.toLocaleString()} unrelated translations evicted`,
      detail:
        "Full flushes reduce invalidation rounds, but destroy useful TLB state. The cost moves from interrupt count into later page-table walks."
    };
  }
  if (result.id === "batched_range") {
    return {
      status: "latency amortized",
      headline: `${result.flush_rounds.toLocaleString()} coalesced flush rounds`,
      detail:
        `Fanout collapses, but updates may remain stale for up to ${(result.max_stale_window_us / 1000).toLocaleString()} ms and refill work lands in visible bursts.`
    };
  }
  return {
    status: "fanout contained",
    headline: `Only ${result.active_cpus} of ${scenario.cores} CPUs join each shootdown`,
    detail:
      `CPU scoping removes remote participants at the cost of ${(result.duplicated_mapping_kib / 1024).toFixed(2)} MiB of duplicated worker-local mapping state.`
  };
}

function timeline(result, scenario) {
  const samples = 96;
  const durationMs = Math.min(scenario.window_seconds * 1000, 2000);
  const spike = Math.max(
    result.p99_latency_us - scenario.base_request_latency_us,
    1
  );
  const patterns = {
    precise_invlpg: [0.68, 0.92, 0.76, 1, 0.84, 0.58],
    full_flush: [0.08, 0.12, 0.85, 0.16, 0.1, 0.65],
    batched_range: [0.02, 0.03, 0.04, 1, 0.05, 0.03, 0.02, 0.7],
    cpu_scoped: [0.08, 0.18, 0.1, 0.35, 0.12, 0.2]
  };
  const pattern = patterns[result.id];

  return Array.from({ length: samples }, (_, index) => {
    const weight = pattern[index % pattern.length];
    return {
      sample: index,
      time_ms: Number(((index / (samples - 1)) * durationMs).toFixed(1)),
      request_success_percent: 100,
      request_latency_us: Math.round(
        scenario.base_request_latency_us + spike * weight
      ),
      remote_ipis: Math.round(
        (result.remote_ipis / samples) * Math.max(weight, 0.05)
      ),
      tlb_refill_work: Math.round(
        (result.refill_work_units / samples) *
          (result.id === "full_flush" ? Math.max(weight, 0.2) : 1)
      )
    };
  });
}

let proofPromise;

async function runtimeProof() {
  proofPromise ??= (async () => {
    const [{ stdout }, bytes] = await Promise.all([
      executeFile(binary, ["--version"], { timeout: 5000 }),
      readFile(binary)
    ]);
    const architecture =
      stdout.match(/assembly=([^ ]+)/)?.[1] ?? process.arch;
    return {
      executable: "bin/tlb-model",
      architecture,
      model_source:
        architecture === "aarch64"
          ? "native/model_aarch64.S"
          : "native/model_x86_64.S",
      executable_bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      output_registers: 12,
      arithmetic: "unsigned 64-bit integer"
    };
  })();
  return proofPromise;
}

export async function simulate(input = {}) {
  const scenario = normalizeScenario(input);
  const comparison = await Promise.all(
    STRATEGIES.map(async (strategy) =>
      derive(await nativeResult(scenario, strategy), scenario)
    )
  );
  const result = comparison.find(({ id }) => id === scenario.strategy);

  return {
    generated_at: new Date().toISOString(),
    scenario,
    result,
    comparison,
    finding: finding(result, scenario),
    timeline: timeline(result, scenario),
    runtime_proof: await runtimeProof(),
    telemetry_contract: {
      spans: ["mm.mapping_change", "mm.tlb_shootdown", "request.handle"],
      metrics: [
        "mm.tlb.remote_ipis",
        "mm.tlb.flush_duration",
        "cpu.dtlb_walk_duration",
        "request.latency"
      ],
      join_keys: ["host_id", "process_id", "cpu_id", "address_space_id"],
      invariant:
        "Mapping-change rate must not consume the CPU or latency budget through remote invalidation and refill work."
    }
  };
}
