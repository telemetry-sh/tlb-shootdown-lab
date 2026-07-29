# Telemetry field guide

TLB shootdowns cross observability layers. The initiating page-table mutation
belongs to the process or memory manager; the remote interrupt and translation
refill happen on other CPUs; the user-visible symptom appears later in a
request.

## Recommended spans

| Span | Important fields |
| --- | --- |
| `mm.mapping_change` | `host_id`, `process_id`, `address_space_id`, `pages`, `operation` |
| `mm.tlb_shootdown` | `address_space_id`, `initiator_cpu`, `target_cpu_count`, `flush_scope`, `duration_us` |
| `request.handle` | `host_id`, `process_id`, `cpu_id`, `request_id`, `latency_us` |

Do not make `cpu_id` a metric label when it creates unacceptable cardinality.
Keep it on structured events or trace spans where it can be queried during an
investigation.

## Recommended metrics

- `mm.tlb.remote_ipis` — remote invalidation fanout.
- `mm.tlb.flush_duration` — time spent completing a flush.
- `cpu.dtlb_walk_duration` — refill cost after useful translations are lost.
- `cpu.dtlb_walk_completed` — completed page-table walks.
- `request.latency` — application symptom.
- `process.mapping_changes` — workload trigger.

## Investigation

1. Locate the request-tail increase and retain the affected hosts and time
   window.
2. Compare mapping-change rate with remote TLB flush count.
3. Split flushes by scope: per-page, range, or full address space.
4. Inspect target CPU count and remote IPI duration.
5. Compare post-flush DTLB walk duration to pre-flush baseline.
6. Determine whether the budget is spent on invalidation rounds, collateral
   refills, a batching window, or duplicated mapping state.

## Invariant

> Mapping-change rate must not consume the CPU or latency budget through remote
> invalidation and refill work.

The lab’s `tlb_shootdown_assessment` wide event puts the application success
rate, request p99, native-model identity, flush fanout, refill work, and CPU
cost into one queryable record.
