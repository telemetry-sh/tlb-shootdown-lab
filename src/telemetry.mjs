export function wideEvent(report) {
  const { scenario, result, finding, runtime_proof: proof } = report;
  return {
    timestamp: report.generated_at,
    event_name: "tlb_shootdown_assessment",
    source: "tlb-shootdown-lab",
    severity:
      result.cpu_utilization_percent >= 90 ||
      result.remote_ipis_per_second >= 100_000
        ? "warn"
        : "info",
    host_id: "lab-host-01",
    process_id: "native-model",
    address_space_id: "mm-lab-01",
    strategy: result.id,
    cores: scenario.cores,
    mapping_changes_per_second: scenario.mapping_changes_per_second,
    pages_per_change: scenario.pages_per_change,
    request_success_percent: result.success_rate_percent,
    request_p99_us: result.p99_latency_us,
    remote_ipis_per_second: result.remote_ipis_per_second,
    flush_rounds_per_second: result.flush_rounds_per_second,
    collateral_translations: result.collateral_translations,
    refill_work_per_second: result.refill_work_per_second,
    shootdown_cpu_percent: result.shootdown_cpu_percent,
    cpu_utilization_percent: result.cpu_utilization_percent,
    max_stale_window_us: result.max_stale_window_us,
    finding_status: finding.status,
    assembly_architecture: proof.architecture,
    model_sha256: proof.sha256
  };
}
