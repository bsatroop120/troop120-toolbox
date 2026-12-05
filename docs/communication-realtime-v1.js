"use strict";
window.createBasecampCommunicationRealtime = function ({client, getActor, getUnit, getGeneration, reconcile}) {
  const table = "toolbox_communication_signal";
  let channel = null, timer = null, retry = null, epoch = 0, session = null;
  let removal = Promise.resolve();

  function refresh() {
    if (!session || !session.valid() || document.hidden || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      if (session?.valid() && !document.hidden) reconcile();
    }, 100);
  }

  function reset() {
    epoch++;
    session = null;
    clearTimeout(timer);
    clearTimeout(retry);
    timer = retry = null;
    if (channel) {
      const old = channel;
      channel = null;
      removal = removal.then(() => client.removeChannel(old)).catch(() => {});
    }
  }

  async function start() {
    const actor = getActor(), unit = getUnit(), generation = getGeneration();
    if (!actor || !unit || session?.valid()) return;
    reset();
    const current = epoch;
    const valid = () => current === epoch && actor === getActor() && unit === getUnit() && generation === getGeneration();
    session = {valid};
    await removal;
    if (!valid() || typeof client.channel !== "function") return;
    const options = {schema: "public", table, filter: "profile_id=eq." + actor};
    const update = payload => { if (valid() && payload?.new?.unit_id === unit) refresh(); };
    const next = client.channel("basecamp-communication:" + current);
    channel = next;
    next.on("postgres_changes", {...options, event: "INSERT"}, update)
      .on("postgres_changes", {...options, event: "UPDATE"}, update)
      .subscribe(status => {
        if (!valid() || channel !== next) return;
        if (status === "SUBSCRIBED") refresh();
        // The SDK rejoins on connection errors and timeouts. A terminal close
        // requires a new channel, while the existing polls remain available.
        if (status === "CLOSED") {
          reset();
          retry = setTimeout(() => {
            if (actor === getActor() && unit === getUnit() && generation === getGeneration()) void start();
          }, 3000);
        }
      });
  }

  function resume() {
    if (document.hidden) return;
    if (getActor() && getUnit() && !session?.valid()) void start();
    refresh();
  }
  window.addEventListener("online", resume);
  window.addEventListener("pageshow", resume);
  document.addEventListener("visibilitychange", resume);
  return {start, reset};
};
