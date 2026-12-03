window.createBasecampBackups = function({client, el, getUnit}) {
  const panel = el("backups-panel");
  const start = el("backups-start");
  const refresh = el("backups-refresh");
  const status = el("backups-status");
  const history = el("backups-history");
  const runUrl = "https://github.com/bsatroop120/basecamp-backups/actions/runs/";
  let sequence = 0;
  let dispatching = false;

  function render(runs) {
    history.replaceChildren();
    for (const run of runs) {
      if (!Number.isSafeInteger(run.id) || run.id < 1) continue;
      const item = document.createElement("li");
      const date = new Date(run.created_at);
      const label = (run.conclusion || run.status || "Unknown").replaceAll("_", " ");
      item.textContent = (Number.isNaN(date.getTime()) ? "Unknown time" : date.toLocaleString()) + " · " + label + " · ";
      const link = document.createElement("a");
      link.href = runUrl + run.id;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "View run and log";
      item.append(link);
      history.append(item);
    }
  }

  async function request(action) {
    const unit_id = getUnit();
    if (!unit_id || panel.hidden) return;
    const ticket = ++sequence;
    const isCurrent = () => ticket === sequence && unit_id === getUnit() && !panel.hidden;
    start.disabled = refresh.disabled = true;
    status.textContent = action === "start" ? "Requesting backup…" : "Loading backup history…";
    try {
      const {data, error} = await client.functions.invoke("basecamp-backups", {body:{action, unit_id}});
      if (!isCurrent()) return;
      if (error || !data || !Array.isArray(data.runs)) {
        status.textContent = action === "start"
          ? "Could not confirm the request. Check GitHub before trying again."
          : "Backup history is unavailable here. Use GitHub for manual runs and logs.";
        return;
      }
      render(data.runs);
      status.textContent = action === "start"
        ? (data.started ? "Backup requested. Refresh history for its result." : "A backup is already queued or running.")
        : (data.runs.length ? "" : "No backup runs yet.");
      start.disabled = data.runs.some(run => run.status !== "completed");
    } catch {
      if (isCurrent()) {
        status.textContent = action === "start"
          ? "Could not confirm the request. Check GitHub before trying again."
          : "Backup history is unavailable here. Use GitHub for manual runs and logs.";
      }
    } finally {
      if (isCurrent()) refresh.disabled = false;
    }
  }

  start.addEventListener("click", async () => {
    if (dispatching || start.disabled || panel.hidden || !getUnit()) return;
    dispatching = true;
    try { await request("start"); } finally { dispatching = false; }
  });
  refresh.addEventListener("click", () => { if (!dispatching) void request("list"); });
  return {
    open() { return request("list"); },
    close() {
      sequence++;
      start.disabled = true;
      status.textContent = "";
      history.replaceChildren();
    }
  };
};
