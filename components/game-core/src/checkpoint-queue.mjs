// Only unnamed checkpoints from the card can replace one another. A turn's
// checkpoint, a named save and a slot operation keep their exact place.
export function checkpointQueue(delay) {
  const jobs = [];
  let running = false;
  let timer;
  const denied = { ok: false, reason: 'denied' };

  function covers(next, old) {
    return old.ordinary && next.mergeable && next.epoch === old.epoch &&
      next.execution === old.execution && next.slot === old.slot &&
      next.conversation === old.conversation && next.history === old.history &&
      next.revision >= old.revision && next.turn === old.turn;
  }

  function wake() {
    clearTimeout(timer);
    if (running) return;
    running = true;
    queueMicrotask(drain);
  }

  // Never hold the storage writer during an ordinary checkpoint's backoff.
  // A later barrier either includes the waiting state or invalidates it.
  function defer(job, ms) {
    const next = jobs[0];
    if (next) {
      if (covers(next, job)) {
        job.resolve(next.promise);
        if (next.ordinary) next.until = Date.now() + ms;
      } else job.resolve(denied);
      return;
    }
    job.until = Date.now() + ms;
    jobs.unshift(job);
  }

  async function drain() {
    while (jobs.length) {
      const job = jobs.shift();
      try {
        if (!job.current()) { job.resolve(denied); continue; }
        const wait = job.ordinary ? Math.max(delay(), job.until - Date.now()) : 0;
        if (wait > 0) {
          if (jobs.length) { defer(job, wait); continue; }
          jobs.unshift(job);
          timer = setTimeout(wake, wait);
          break;
        }
        const result = await job.write();
        if (job.ordinary && result.retryIn && job.current()) defer(job, result.retryIn);
        else job.resolve(result);
      } catch (error) { job.reject(error); }
    }
    running = false;
  }

  function enqueue(spec) {
    const last = jobs.at(-1);
    if (last && covers(spec, last)) {
      // Keep one promise even under continuous input. A critical checkpoint
      // can immediately use the reservation, without inheriting a delay.
      const until = spec.ordinary ? last.until : 0;
      Object.assign(last, spec, { until });
      wake();
      return last.promise;
    }
    let resolve, reject;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    jobs.push({ ...spec, until: 0, promise, resolve, reject });
    wake();
    return promise;
  }

  function reset() {
    clearTimeout(timer);
    for (const job of jobs.splice(0)) job.resolve(denied);
  }
  return { enqueue, reset };
}
