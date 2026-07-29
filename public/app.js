const defaults = {
  cores: 32,
  mapping_changes_per_second: 5000,
  pages_per_change: 8,
  window_seconds: 10,
  base_request_latency_us: 120,
  requests_per_second: 200000,
  batch_window_ms: 20,
  strategy: "precise_invlpg"
};

const strategies = [
  ["precise_invlpg", "00", "page-by-page", "INVLPG"],
  ["full_flush", "01", "full TLB flush", "CR3 / ASID"],
  ["batched_range", "02", "batched range", "FLUSH RANGE"],
  ["cpu_scoped", "03", "CPU-scoped map", "MM CPU MASK"]
];

const state = { ...defaults };
const format = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1
});
const picker = document.querySelector("#strategy-picker");
const errorBox = document.querySelector("#error");
const inputs = [...document.querySelectorAll('input[type="range"]')];
let timer;
let requestSequence = 0;

for (const [id, index, label, instruction] of strategies) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "strategy-button";
  button.dataset.strategy = id;
  button.setAttribute("aria-pressed", String(id === state.strategy));
  button.innerHTML = `<span>${index}</span><b>${label}</b><code>${instruction}</code>`;
  button.addEventListener("click", () => {
    state.strategy = id;
    updateStrategy();
    schedule();
  });
  picker.append(button);
}

for (const input of inputs) {
  input.addEventListener("input", () => {
    state[input.name] = Number(input.value);
    updateControls();
    schedule();
  });
}

document.querySelector("#reset").addEventListener("click", () => {
  Object.assign(state, defaults);
  for (const input of inputs) input.value = String(state[input.name]);
  updateStrategy();
  updateControls();
  schedule(0);
});

function updateStrategy() {
  for (const button of picker.children) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.strategy === state.strategy)
    );
  }
  for (const control of document.querySelectorAll(".conditional")) {
    control.hidden = control.dataset.strategy !== state.strategy;
  }
}

function display(name, value) {
  if (name === "mapping_changes_per_second") return format.format(value);
  if (name === "requests_per_second") return `${compact.format(value)}/s`;
  if (name === "base_request_latency_us") return `${format.format(value)} µs`;
  if (name === "batch_window_ms") return `${format.format(value)} ms`;
  return format.format(value);
}

function updateControls() {
  for (const input of inputs) {
    const value = state[input.name];
    document.querySelector(`output[data-for="${input.name}"]`).textContent =
      display(input.name, value);
    const progress =
      ((value - Number(input.min)) /
        Math.max(Number(input.max) - Number(input.min), 1)) *
      100;
    input.style.setProperty("--fill", `${progress}%`);
  }
}

function schedule(delay = 120) {
  clearTimeout(timer);
  timer = setTimeout(run, delay);
}

async function run() {
  const sequence = ++requestSequence;
  document.body.classList.add("loading");
  errorBox.hidden = true;
  try {
    const response = await fetch("/api/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(state)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "simulation failed");
    if (sequence === requestSequence) render(payload);
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    if (sequence === requestSequence) document.body.classList.remove("loading");
  }
}

function render(payload) {
  const { result, finding, runtime_proof: proof } = payload;
  document.querySelector("#finding-status").textContent = finding.status;
  document.querySelector("#finding-headline").textContent = finding.headline;
  document.querySelector("#finding-detail").textContent = finding.detail;
  document.querySelector("#metric-success").textContent =
    `${result.success_rate_percent.toFixed(0)}%`;
  document.querySelector("#metric-ipis").textContent = compact.format(
    result.remote_ipis_per_second
  );
  document.querySelector("#metric-cpu").textContent =
    `${result.shootdown_cpu_percent.toFixed(2)}%`;
  document.querySelector("#metric-p99").textContent =
    `${format.format(result.p99_latency_us)} µs`;

  document.querySelector("#arch-chip").textContent =
    `${proof.architecture} assembly`;
  document.querySelector("#proof-arch").textContent = proof.architecture;
  document.querySelector("#proof-source").textContent = proof.model_source;
  document.querySelector("#proof-size").textContent =
    `${format.format(proof.executable_bytes)} bytes`;
  document.querySelector("#proof-digest").textContent =
    `${proof.sha256.slice(0, 18)}…`;

  drawChart(payload.timeline, payload.scenario);
  drawComparison(payload.comparison, payload.scenario.strategy);
}

function element(name, attributes = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, value);
  }
  return node;
}

function drawChart(points, scenario) {
  const svg = document.querySelector("#timeline");
  const title = svg.querySelector("title").cloneNode(true);
  const description = svg.querySelector("desc").cloneNode(true);
  svg.replaceChildren(title, description);

  const width = 900;
  const height = 300;
  const left = 48;
  const right = 52;
  const top = 22;
  const bottom = 38;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const maximumLatency = Math.max(
    scenario.base_request_latency_us + 1,
    ...points.map(({ request_latency_us: value }) => value)
  );
  const x = (index) => left + (index / (points.length - 1)) * chartWidth;
  const latencyY = (value) =>
    top +
    ((maximumLatency - value) /
      Math.max(maximumLatency - scenario.base_request_latency_us, 1)) *
      chartHeight;
  const successY = (value) => top + ((100 - value) / 10) * chartHeight;

  for (let row = 0; row <= 4; row++) {
    const y = top + (row / 4) * chartHeight;
    svg.append(
      element("line", {
        x1: left,
        y1: y,
        x2: width - right,
        y2: y,
        stroke: "#292e2f",
        "stroke-width": "1"
      })
    );
    const latencyLabel = element("text", {
      x: left - 8,
      y: y + 3,
      "text-anchor": "end"
    });
    latencyLabel.textContent = `${Math.round(
      maximumLatency -
        (row / 4) * (maximumLatency - scenario.base_request_latency_us)
    )}µs`;
    svg.append(latencyLabel);
  }

  const areaPath = [
    `M ${x(0)} ${height - bottom}`,
    ...points.map(
      (point, index) => `L ${x(index)} ${latencyY(point.request_latency_us)}`
    ),
    `L ${x(points.length - 1)} ${height - bottom}`,
    "Z"
  ].join(" ");
  svg.append(
    element("path", {
      d: areaPath,
      fill: "rgba(255,95,86,.09)"
    }),
    element("polyline", {
      points: points
        .map(
          (point, index) =>
            `${x(index)},${latencyY(point.request_latency_us)}`
        )
        .join(" "),
      fill: "none",
      stroke: "#ff5f56",
      "stroke-width": "2.5",
      "vector-effect": "non-scaling-stroke"
    }),
    element("polyline", {
      points: points
        .map(
          (point, index) =>
            `${x(index)},${successY(point.request_success_percent)}`
        )
        .join(" "),
      fill: "none",
      stroke: "#d9ff43",
      "stroke-width": "2",
      "vector-effect": "non-scaling-stroke"
    })
  );

  const successLabel = element("text", {
    x: width - right + 8,
    y: top + 3
  });
  successLabel.textContent = "100%";
  successLabel.style.fill = "#d9ff43";
  svg.append(successLabel);

  for (const index of [0, Math.floor((points.length - 1) / 2), points.length - 1]) {
    const label = element("text", {
      x: x(index),
      y: height - 13,
      "text-anchor":
        index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"
    });
    label.textContent = `${points[index].time_ms}ms`;
    svg.append(label);
  }
}

function drawComparison(results, selected) {
  const container = document.querySelector("#comparison");
  container.replaceChildren();
  for (const [index, result] of results.entries()) {
    const card = document.createElement("article");
    card.className = `strategy-card${result.id === selected ? " selected" : ""}`;
    const tradeoff =
      result.max_stale_window_us > 0
        ? `${format.format(result.max_stale_window_us / 1000)} ms stale`
        : result.duplicated_mapping_kib > 0
          ? `${(result.duplicated_mapping_kib / 1024).toFixed(2)} MiB`
          : result.collateral_translations > 0
            ? `${compact.format(result.collateral_translations)} refills`
            : "none";
    card.innerHTML = `
      <header><span>0${index}</span><h3>${result.label}</h3><code>${result.instruction}</code></header>
      <dl>
        <div><dt>remote IPIs / s</dt><dd>${compact.format(result.remote_ipis_per_second)}</dd></div>
        <div><dt>flush rounds / s</dt><dd>${compact.format(result.flush_rounds_per_second)}</dd></div>
        <div><dt>request p99</dt><dd>${format.format(result.p99_latency_us)} µs</dd></div>
        <div><dt>shootdown CPU</dt><dd>${result.shootdown_cpu_percent.toFixed(2)}%</dd></div>
        <div><dt>tradeoff</dt><dd>${tradeoff}</dd></div>
      </dl>`;
    container.append(card);
  }
}

updateStrategy();
updateControls();
run();
