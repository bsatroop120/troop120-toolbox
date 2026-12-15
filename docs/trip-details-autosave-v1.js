"use strict";

// A document editor supplies its event-scoped save RPC and current server version.
(function (root, factory) {
 const createAutosave = factory();
 if (typeof module === "object" && module.exports) module.exports = createAutosave;
 else root.createBasecampTripDetailsAutosave = createAutosave;
})(typeof window === "object" ? window : globalThis, function () {
 return function createAutosave({ version, save, onStatus = () => {}, delay = 450 }) {
  const pending = new Map();
  let timer = null;
  let active = null;
  let blocked = null;

  function enqueue(field, change) {
   pending.set(field, change);
   clearTimeout(timer);
   if (!blocked && !active) {
    onStatus("pending");
    timer = setTimeout(flush, delay);
   }
  }

  function flush() {
   clearTimeout(timer);
   if (active) return active;
   if (blocked || !pending.size) return Promise.resolve(!blocked);

   active = Promise.resolve().then(async () => {
    try {
     while (pending.size) {
      const batch = new Map(pending);
      pending.clear();
      try {
       onStatus("saving");
       const nextVersion = await save(version, [...batch.values()]);
       if (!Number.isInteger(nextVersion) || nextVersion <= version) {
        throw new Error("Invalid Trip Details save response");
       }
       version = nextVersion;
      } catch (error) {
       for (const [field, change] of batch) {
        if (!pending.has(field)) pending.set(field, change);
       }
       blocked = error?.code === "40001" ? "conflict" : "error";
       onStatus(blocked, error);
       return false;
      }
     }
     onStatus("saved");
     return true;
    } finally {
     active = null;
    }
   });
   return active;
  }

  return {
   set(field, value) {
    enqueue(field, { field, value: structuredClone(value), reset: false });
   },
   reset(field) {
    enqueue(field, { field, reset: true });
   },
   flush,
   getPendingChanges: () => structuredClone([...pending.values()]),
   hasUnsavedChanges: () => !!active || pending.size > 0,
   retry() {
    // Keep the expected version on retry. A conflict requires reloading
    // and reviewing changes before the editor opens a new save session.
    if (blocked === "conflict") return Promise.resolve(false);
    blocked = null;
    return flush();
   }
  };
 };
});
