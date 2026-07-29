# TLB Shootdown Lab

[![ci](https://github.com/telemetry-sh/tlb-shootdown-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/telemetry-sh/tlb-shootdown-lab/actions/workflows/ci.yml)
[![Assembly](https://img.shields.io/badge/core-Assembly-d9ff43.svg)](native/)
[![License: MIT](https://img.shields.io/badge/License-MIT-d9ff43.svg)](LICENSE)

An executable Assembly observability lab for a cost that often falls between
application spans: cross-CPU TLB invalidation.

When software changes a page table, CPUs that may have cached the old
translation must stop using it. A page-by-page policy preserves unrelated TLB
entries but can create an interrupt storm. A broad flush reduces invalidation
rounds but moves the cost into later page-table walks. Requests may still return
HTTP 200 throughout.

The interactive lab compares four policies:

- **Page-by-page** — precise invalidation with maximum remote fanout.
- **Full TLB flush** — fewer rounds, more collateral refill work.
- **Batched range** — amortized fanout with a bounded stale window and bursts.
- **CPU-scoped mapping** — fewer participating CPUs at a memory-isolation cost.

The native model has matching AArch64 and x86-64 implementations. It uses
unsigned 64-bit integer arithmetic and produces bit-for-bit identical outcomes
on both architectures.

## Baseline

The default scenario models 32 CPUs, 5,000 mapping changes per second, eight
pages per change, and 200,000 requests per second.

| Policy | Remote IPIs/s | Flush rounds/s | Shootdown CPU | Request p99 | Primary tradeoff |
| --- | ---: | ---: | ---: | ---: | --- |
| Page-by-page | 1,240,000 | 40,000 | 24.00% | 168 µs | interrupt fanout |
| Full TLB flush | 155,000 | 5,000 | 4.00% | 141 µs | 102.4M collateral entries |
| Batched range | 1,550 | 50 | 0.04% | 193 µs | 20 ms stale window |
| CPU-scoped mapping | 35,000 | 5,000 | 0.37% | 136 µs | 256 KiB duplication |

All four report a 100% application success rate. That green signal does not
explain interrupt time, TLB refill work, or the resulting request tail.

## Run it

Requires a C toolchain, `make`, and Node.js 20 or newer.

```bash
npm ci
npm run build
npm test
npm start
```

Open <http://localhost:3000>.

The Makefile selects `native/model_aarch64.S` on AArch64 and
`native/model_x86_64.S` on x86-64.

Docker is also supported:

```bash
docker compose up --build
```

Use the model without the browser:

```bash
npm run model

curl -s http://localhost:3000/api/simulate \
  -H 'content-type: application/json' \
  -d '{"strategy":"batched_range","batch_window_ms":50}'
```

## Why telemetry.sh catches it

The application knows that a request took longer. Kernel telemetry knows that a
mapping change triggered a flush, remote interrupts, and later TLB walks.
Neither view is sufficient alone.

Correlate:

```text
mm.mapping_change
  └─ mm.tlb_shootdown       address_space_id + host_id
       ├─ remote IPI        cpu_id
       ├─ TLB refill work   hardware counters
       └─ request.handle    shared time window + process_id
```

Useful signals include:

- `mm.tlb.remote_ipis`
- `mm.tlb.flush_duration`
- `cpu.dtlb_walk_duration`
- `request.latency`
- `address_space_id`, `host_id`, `process_id`, and `cpu_id`

Linux exposes `trace_tlb_flush()` tracepoints for flush timing. Its x86 TLB
documentation also describes performance counters for completed DTLB walks and
walk duration.

Preview the telemetry.sh wide event without sending anything:

```bash
npm run telemetry
```

To ingest one assessment event into your telemetry.sh account:

```bash
TELEMETRY_SH_API_KEY=… npm run telemetry -- --send
```

The exporter is dry-run by default. `TELEMETRY_SH_TABLE` and
`TELEMETRY_SH_LOG_URL` are optional overrides.

See [the telemetry field guide](docs/telemetry.md) for an investigation
checklist.

## Architecture

```text
browser controls
      │
      ▼
zero-dependency Node API
      │ execFile + validated integer arguments
      ▼
native runner.c
      │ System V / AArch64 ABI
      ▼
model_x86_64.S or model_aarch64.S
      │ 12 uint64 outputs
      ▼
derived latency, CPU, fanout, timeline, and telemetry event
```

## Scope

This is a deterministic teaching model, not a hardware benchmark. It does not
execute privileged invalidation instructions or modify the host page tables.
The constants turn invalidation rounds, CPU participation, and collateral
entries into comparable workload costs. Use real kernel tracepoints and
architecture-appropriate performance counters for production diagnosis.

## References

- [Linux: Cache and TLB Flushing](https://www.kernel.org/doc/html/latest/core-api/cachetlb.html)
- [Linux x86 TLB documentation](https://kernel.org/doc/html/next/arch/x86/tlb.html)
- [Linux memory-management documentation](https://www.kernel.org/doc/html/latest/mm/)

## License

MIT
