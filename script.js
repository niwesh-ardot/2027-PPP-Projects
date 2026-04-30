const CSV_URL = "data/ppp_2027_projects.csv";

const state = {
  raw: [],
  projects: [],
  filters: {
    district: "all",
    bucket: "all",
    risk: "all",
    search: ""
  },
  openJob: null
};

const bucketColors = {
  "Advance as Scoped": "#278553",
  "Advance with Scope Revision": "#1769aa",
  "Reconcile District vs AM": "#b7791f",
  "Program/STIP Decision Needed": "#6554c0",
  "Cost Impact Review": "#b83232"
};

function parseCSV(text) {
  const rows = [];
  let row = [];
  let value = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      value += '"';
      i++;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i++;
      row.push(value);
      if (row.some(cell => cell.trim() !== "")) rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }

  if (value || row.length) {
    row.push(value);
    if (row.some(cell => cell.trim() !== "")) rows.push(row);
  }

  const headers = rows.shift().map(h => h.trim());
  return rows.map(r => {
    const obj = {};
    headers.forEach((h, idx) => obj[h] = (r[idx] || "").trim());
    return obj;
  });
}

function moneyToNumber(value) {
  if (!value) return 0;
  const cleaned = String(value).replace(/[^0-9.-]+/g, "");
  return Number(cleaned || 0);
}

function numberToMoney(value) {
  if (!Number.isFinite(value)) return "$0";
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function normalizeText(value) {
  return (value || "").toString().trim();
}

function includesAny(text, terms) {
  const t = text.toLowerCase();
  return terms.some(term => t.includes(term));
}


function getManualBucket(row) {
  const raw = normalizeText(row["Decision Bucket"]);
  if (!raw || raw === "-") return "Advance as Scoped";

  const canonical = {
    "advance as scoped": "Advance as Scoped",
    "advance with scope revision": "Advance with Scope Revision",
    "reconcile district vs am": "Reconcile District vs AM",
    "program/stip decision needed": "Program/STIP Decision Needed",
    "cost impact review": "Cost Impact Review"
  };

  const key = raw.toLowerCase().replace(/\s+/g, " ").trim();
  return canonical[key] || raw;
}

function actionFromManualBucket(bucket, hasRailroad) {
  if (bucket === "Advance as Scoped") {
    return hasRailroad
      ? "Advance as scoped, with railroad/schedule coordination tracked during plan development."
      : "Advance as scoped after routine estimate and schedule validation.";
  }

  if (bucket === "Advance with Scope Revision") {
    return "Confirm District/AM comments and update final scope language before management approval.";
  }

  if (bucket === "Reconcile District vs AM") {
    return "Pull into PM/District/AM reconciliation and document final scope before approval.";
  }

  if (bucket === "Program/STIP Decision Needed") {
    return "Confirm program/STIP status before treating as an active 2027 scoping item.";
  }

  if (bucket === "Cost Impact Review") {
    return "Validate cost impact and funding exposure before final approval.";
  }

  return "Review PM notes and confirm final action.";
}

function riskFromManualBucket(bucket, railroad) {
  const hasRailroad = railroad && railroad !== "-" && !railroad.toLowerCase().includes("no rr");

  let risk = "Low";
  if (bucket === "Advance with Scope Revision") risk = "Moderate";
  if (bucket === "Reconcile District vs AM" || bucket === "Program/STIP Decision Needed" || bucket === "Cost Impact Review") risk = "High";
  if (hasRailroad && risk === "Low") risk = "Moderate";

  return { risk, hasRailroad };
}

function classifyProject(row) {
  const districtComments = normalizeText(row["District Comments"]);
  const amComments = normalizeText(row["AM Comments"]);
  const pmNotes = normalizeText(row["PM Notes"]);
  const scope = normalizeText(row["Scope of Work"]);
  const railroad = normalizeText(row["Railroad Involvement"]);
  const bucket = getManualBucket(row);
  const { risk, hasRailroad } = riskFromManualBucket(bucket, railroad);
  const suggestedAction = actionFromManualBucket(bucket, hasRailroad);
  const pmAction = normalizeText(row["PM Action"]);

  const project = {
    job: normalizeText(row["Job #"]),
    name: normalizeText(row["Job Name"]),
    district: normalizeText(row["District"]),
    county: normalizeText(row["County"]),
    route: normalizeText(row["Routes"]),
    length: Number(normalizeText(row["Length"])) || 0,
    scope,
    railroad,
    districtComments,
    amComments,
    pmNotes,
    priority: normalizeText(row["Priority"]),
    cost: moneyToNumber(row["PCPM Cost"] || row["PCPM Cost "]),
    bucket,
    action: pmAction,
    suggestedAction,
    risk,
    hasRailroad
  };

  project.searchBlob = [
    project.job,
    project.name,
    project.district,
    project.county,
    project.route,
    project.scope,
    project.railroad,
    project.districtComments,
    project.amComments,
    project.pmNotes,
    project.bucket,
    project.action,
    project.suggestedAction,
    project.risk
  ].join(" ").toLowerCase();

  return project;
}

function summarize(projects) {
  return projects.reduce((acc, p) => {
    acc.projects += 1;
    acc.cost += p.cost;
    acc.miles += p.length;
    if (p.bucket === "Reconcile District vs AM") acc.conflict += 1;
    if (p.hasRailroad) acc.railroad += 1;
    return acc;
  }, { projects: 0, cost: 0, miles: 0, conflict: 0, railroad: 0 });
}

function groupBy(items, keyFn) {
  return items.reduce((acc, item) => {
    const key = keyFn(item);
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function renderKPIs() {
  const s = summarize(state.projects);
  setText("kpiProjects", s.projects.toString());
  setText("kpiCost", numberToMoney(s.cost));
  setText("kpiMiles", s.miles.toLocaleString(undefined, { maximumFractionDigits: 1 }));
  setText("kpiConflict", s.conflict.toString());
  setText("kpiRailroad", s.railroad.toString());
  setText("donutCenter", s.projects.toString());

  const advance = state.projects.filter(p => p.bucket === "Advance as Scoped").length;
  const revise = state.projects.filter(p => p.bucket === "Advance with Scope Revision").length;
  const conflict = state.projects.filter(p => p.bucket === "Reconcile District vs AM").length;
  const program = state.projects.filter(p => p.bucket === "Program/STIP Decision Needed").length;

  const readyCost = state.projects.filter(p => p.bucket === "Advance as Scoped").reduce((a, p) => a + p.cost, 0);
  const conflictCost = state.projects.filter(p => p.bucket === "Reconcile District vs AM").reduce((a, p) => a + p.cost, 0);

  setText("executiveNarrative",
    `The 2027 PPP package includes ${s.projects} projects across all 10 districts, totaling ${s.miles.toFixed(1)} miles and ${numberToMoney(s.cost)} in PCPM cost. The cleanest consent package is ${advance} projects worth ${numberToMoney(readyCost)}. The primary management discussion should focus on ${conflict} reconciliation items worth ${numberToMoney(conflictCost)}, plus any project with railroad coordination or program/STIP status risk.`
  );

  const counts = [
    ["Advance as Scoped", advance],
    ["Advance with Scope Revision", revise],
    ["Reconcile District vs AM", conflict],
    ["Program/STIP Decision Needed", program]
  ].filter(([, count]) => count > 0);

  let degreeStart = 0;
  const gradients = counts.map(([bucket, count]) => {
    const deg = (count / s.projects) * 360;
    const part = `${bucketColors[bucket]} ${degreeStart}deg ${degreeStart + deg}deg`;
    degreeStart += deg;
    return part;
  });
  document.getElementById("decisionDonut").style.background = `conic-gradient(${gradients.join(",")})`;

  document.getElementById("legend").innerHTML = counts.map(([bucket, count]) => {
    const pct = ((count / s.projects) * 100).toFixed(0);
    return `
      <div class="legend-item">
        <span class="legend-dot" style="background:${bucketColors[bucket]};"></span>
        <span>${bucket}</span>
        <strong>${count} / ${pct}%</strong>
      </div>
    `;
  }).join("");
}

function renderBuckets() {
  const grouped = groupBy(state.projects, p => p.bucket);
  const order = ["Advance as Scoped", "Advance with Scope Revision", "Reconcile District vs AM", "Program/STIP Decision Needed", "Cost Impact Review"];
  const grid = document.getElementById("bucketGrid");

  grid.innerHTML = order.filter(bucket => grouped[bucket]).map(bucket => {
    const projects = grouped[bucket];
    const s = summarize(projects);
    return `
      <article class="bucket-card" data-bucket="${bucket}">
        <div class="bucket-top">
          <h4>${bucket}</h4>
          <span class="chip">${numberToMoney(s.cost)}</span>
        </div>
        <strong>${s.projects}</strong>
        <p>${s.miles.toFixed(1)} miles • ${s.railroad} RR risk • ${s.conflict} conflict</p>
      </article>
    `;
  }).join("");

  grid.querySelectorAll(".bucket-card").forEach(card => {
    card.addEventListener("click", () => {
      state.filters.bucket = card.dataset.bucket;
      document.getElementById("bucketFilter").value = state.filters.bucket;
      renderProjectTable();
      document.getElementById("projects").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

function renderDistricts() {
  const grouped = groupBy(state.projects, p => p.district || "N/A");
  const districts = Object.keys(grouped).sort((a, b) => Number(a) - Number(b));
  const maxCost = Math.max(...districts.map(d => summarize(grouped[d]).cost), 1);
  const maxMiles = Math.max(...districts.map(d => summarize(grouped[d]).miles), 1);
  const grid = document.getElementById("districtGrid");

  grid.innerHTML = districts.map(d => {
    const items = grouped[d];
    const s = summarize(items);
    const highRisk = items.filter(p => p.risk === "High").length;
    const conflict = items.filter(p => p.bucket === "Reconcile District vs AM").length;
    return `
      <article class="district-card">
        <h4>District ${d}<span class="chip">${s.projects} jobs</span></h4>
        ${metricLine("Cost", numberToMoney(s.cost), s.cost / maxCost)}
        ${metricLine("Miles", s.miles.toFixed(1), s.miles / maxMiles)}
        ${metricLine("Conflict", conflict, Math.min(conflict / Math.max(s.projects, 1), 1), "conflict")}
        ${metricLine("RR Risk", s.railroad, Math.min(s.railroad / Math.max(s.projects, 1), 1), "rail")}
        ${metricLine("High Risk", highRisk, Math.min(highRisk / Math.max(s.projects, 1), 1), "conflict")}
      </article>
    `;
  }).join("");
}

function metricLine(label, value, pct, extraClass = "") {
  return `
    <div class="metric-line">
      <span>${label}</span>
      <div class="bar ${extraClass}"><span style="width:${Math.max(4, pct * 100)}%"></span></div>
      <strong>${value}</strong>
    </div>
  `;
}

function renderDecisionQueue() {
  const queue = [...state.projects]
    .filter(p => p.risk === "High" || p.bucket === "Reconcile District vs AM" || p.bucket === "Program/STIP Decision Needed")
    .sort((a, b) => {
      const riskRank = { High: 3, Moderate: 2, Low: 1 };
      const pa = Number(a.priority) || 999;
      const pb = Number(b.priority) || 999;
      return (riskRank[b.risk] - riskRank[a.risk]) || (pa - pb) || (b.cost - a.cost);
    })
    .slice(0, 9);

  const grid = document.getElementById("decisionQueue");
  grid.innerHTML = queue.map(p => `
    <article class="queue-card">
      <div class="job-line">
        <h4>${p.job} • D${p.district}</h4>
        <span class="risk-pill risk-${p.risk}">${p.risk}</span>
      </div>
      <p><strong>${escapeHtml(p.name)}</strong><br>${escapeHtml(p.county)} • ${escapeHtml(p.route)}</p>
      <p>${escapeHtml(p.action)}</p>
      <div class="queue-meta">
        <span class="chip">${numberToMoney(p.cost)}</span>
        <span class="chip">${p.length.toFixed(2)} mi</span>
        <span class="chip">Priority ${p.priority || "N/A"}</span>
      </div>
    </article>
  `).join("");
}

function populateFilters() {
  const districtFilter = document.getElementById("districtFilter");
  const bucketFilter = document.getElementById("bucketFilter");

  const districts = [...new Set(state.projects.map(p => p.district).filter(Boolean))]
    .sort((a, b) => Number(a) - Number(b));

  districtFilter.innerHTML = `<option value="all">All districts</option>` +
    districts.map(d => `<option value="${d}">District ${d}</option>`).join("");

  const buckets = [...new Set(state.projects.map(p => p.bucket))]
    .sort((a, b) => a.localeCompare(b));

  bucketFilter.innerHTML = `<option value="all">All buckets</option>` +
    buckets.map(b => `<option value="${b}">${b}</option>`).join("");
}

function getFilteredProjects() {
  return state.projects.filter(p => {
    if (state.filters.district !== "all" && p.district !== state.filters.district) return false;
    if (state.filters.bucket !== "all" && p.bucket !== state.filters.bucket) return false;
    if (state.filters.risk !== "all" && p.risk !== state.filters.risk) return false;
    if (state.filters.search && !p.searchBlob.includes(state.filters.search.toLowerCase())) return false;
    return true;
  });
}

function renderProjectTable() {
  const visible = getFilteredProjects();
  const tbody = document.getElementById("projectTable");
  setText("visibleCount", visible.length.toString());

  tbody.innerHTML = visible.map(p => {
    const row = `
      <tr class="project-row" data-job="${p.job}">
        <td>
          <div class="job-title">${p.job}</div>
          <div class="job-subtitle">${escapeHtml(p.name)}</div>
        </td>
        <td>D${p.district}</td>
        <td>${escapeHtml(p.county)}<div class="job-subtitle">${escapeHtml(p.route)}</div></td>
        <td>${p.length.toFixed(2)} mi</td>
        <td>${numberToMoney(p.cost)}</td>
        <td>${p.priority || "N/A"}</td>
        <td><span class="bucket-pill">${p.bucket}</span></td>
        <td><span class="risk-pill risk-${p.risk}">${p.risk}</span></td>
        <td>
          <textarea class="pm-action-input" data-job="${escapeHtml(p.job)}" rows="3" placeholder="${escapeHtml(p.suggestedAction)}">${escapeHtml(p.action)}</textarea>
        </td>
      </tr>
    `;

    if (state.openJob === p.job) {
      return row + renderDetailRow(p);
    }
    return row;
  }).join("");

  tbody.querySelectorAll(".project-row").forEach(row => {
    row.addEventListener("click", () => {
      state.openJob = state.openJob === row.dataset.job ? null : row.dataset.job;
      renderProjectTable();
    });
  });

  tbody.querySelectorAll(".pm-action-input").forEach(input => {
    input.addEventListener("click", event => event.stopPropagation());
    input.addEventListener("input", event => {
      const job = event.target.dataset.job;
      const project = state.projects.find(item => item.job === job);
      if (!project) return;
      project.action = event.target.value;
      const key = `pm_action_${job}`;
      localStorage.setItem(key, project.action);
    });
  });
}

function renderDetailRow(p) {
  return `
    <tr class="detail-row">
      <td colspan="9">
        <div class="detail-card">
          <div>
            <span class="detail-label">Scope of Work</span>
            <p>${escapeHtml(p.scope || "No scope noted.")}</p>
          </div>
          <div>
            <span class="detail-label">District Comments</span>
            <p>${escapeHtml(p.districtComments || "No district comments noted.")}</p>
          </div>
          <div>
            <span class="detail-label">AM Comments</span>
            <p>${escapeHtml(p.amComments || "No AM comments noted.")}</p>
          </div>
          <div>
            <span class="detail-label">Railroad / Schedule Note</span>
            <p>${escapeHtml(p.railroad || "No railroad involvement noted.")}</p>
          </div>
        </div>
      </td>
    </tr>
  `;
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function buildFilteredCsv() {
  const visible = getFilteredProjects();
  const headers = [
    "Job #",
    "Job Name",
    "District",
    "County",
    "Routes",
    "Length",
    "PCPM Cost",
    "Priority",
    "Decision Bucket",
    "Risk",
    "PM Action",
    "Scope of Work",
    "District Comments",
    "AM Comments",
    "Railroad Involvement",
    "PM Notes"
  ];

  const rows = visible.map(p => [
    p.job,
    p.name,
    `D${p.district}`,
    p.county,
    p.route,
    p.length.toFixed(2),
    numberToMoney(p.cost),
    p.priority || "N/A",
    p.bucket,
    p.risk,
    p.action,
    p.scope,
    p.districtComments,
    p.amComments,
    p.railroad,
    p.pmNotes
  ]);

  return [headers, ...rows].map(row => row.map(csvEscape).join(",")).join("\n");
}

function downloadFilteredCsv() {
  const csv = buildFilteredCsv();
  const bucket = state.filters.bucket === "all" ? "all-buckets" : state.filters.bucket.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const district = state.filters.district === "all" ? "all-districts" : `district-${state.filters.district}`;
  const risk = state.filters.risk === "all" ? "all-risks" : `${state.filters.risk.toLowerCase()}-risk`;
  const filename = `ppp_2027_filtered_${district}_${bucket}_${risk}.csv`;

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function attachEvents() {
  document.getElementById("districtFilter").addEventListener("change", e => {
    state.filters.district = e.target.value;
    renderProjectTable();
  });

  document.getElementById("bucketFilter").addEventListener("change", e => {
    state.filters.bucket = e.target.value;
    renderProjectTable();
  });

  document.getElementById("riskFilter").addEventListener("change", e => {
    state.filters.risk = e.target.value;
    renderProjectTable();
  });

  document.getElementById("searchInput").addEventListener("input", e => {
    state.filters.search = e.target.value.trim();
    renderProjectTable();
  });

  document.getElementById("resetFilters").addEventListener("click", () => {
    state.filters = { district: "all", bucket: "all", risk: "all", search: "" };
    state.openJob = null;
    document.getElementById("districtFilter").value = "all";
    document.getElementById("bucketFilter").value = "all";
    document.getElementById("riskFilter").value = "all";
    document.getElementById("searchInput").value = "";
    renderProjectTable();
  });

  const downloadFilteredButton = document.getElementById("downloadFilteredCsv");
  if (downloadFilteredButton) {
    downloadFilteredButton.addEventListener("click", downloadFilteredCsv);
  }

  document.getElementById("downloadCsv").addEventListener("click", () => {
    const link = document.createElement("a");
    link.href = CSV_URL;
    link.download = "ppp_2027_projects.csv";
    link.click();
  });
}

async function init() {
  try {
    const response = await fetch(CSV_URL);
    const text = await response.text();
    state.raw = parseCSV(text);
    state.projects = state.raw.map(classifyProject);
    state.projects.forEach(project => {
      const savedAction = localStorage.getItem(`pm_action_${project.job}`);
      if (savedAction !== null) project.action = savedAction;
    });

    populateFilters();
    renderKPIs();
    renderBuckets();
    renderDistricts();
    renderDecisionQueue();
    renderProjectTable();
    attachEvents();
  } catch (error) {
    document.body.innerHTML = `
      <main class="panel" style="margin: 40px;">
        <h1>Dashboard could not load</h1>
        <p>Please open this website through a local server, not directly from the file system.</p>
        <p>Example: <code>python -m http.server 8000</code>, then visit <code>http://localhost:8000</code>.</p>
        <pre>${escapeHtml(error.message)}</pre>
      </main>
    `;
  }
}

init();
