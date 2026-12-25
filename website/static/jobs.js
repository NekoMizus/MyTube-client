import { api } from './client.js';

// Tell other tabs to recheck their cards without sharing any video or job details.
export const watchQueue = typeof BroadcastChannel === 'undefined' ? null :
  new BroadcastChannel('mytube:downloads:' + document.body.dataset.user);

// A 202 starts a job. Polling returns 200 even while the job is active or if it failed.
export function downloadJob(task, options) {
  return runJob('/downloads', task, options);
}

export async function runJob(path, task, {waiting, signal} = {}) {
  let response = await api(path, {method:'POST', json:task, signal});
  let job = await response.json();
  if (response.status === 202 && task.kind === 'video') watchQueue?.postMessage('queued');
  while (response.ok && (response.status === 202 || ['queued', 'running'].includes(job.state))) {
    if (!Number.isSafeInteger(job.id)) throw new Error('Missing job ID');
    if (waiting) await waiting(job);
    const seconds = Number(response.headers.get('Retry-After')) || 2;
    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
    signal?.throwIfAborted();
    response = await api('/jobs/' + job.id, {signal});
    job = await response.json();
    if (response.status === 404) return {ok:false, status:404, error:'This job is no longer in the queue.'};
  }
  return {
    ok:response.ok && job.state !== 'failed', status:job.status ?? response.status,
    error:job.error?.message, result:job.result
  };
}

// Each response commits a prefix. Only the original first ID can be Up next.
export async function queueVideos(ids, progress, signal, mode) {
  let processed = 0;
  while (processed < ids.length) {
    signal.throwIfAborted();
    const batch = ids.slice(processed, processed + 250);
    const response = await api('/downloads/batch', {method:'POST', json:{video_ids:batch, mode}, signal});
    const result = await response.json();
    signal.throwIfAborted();
    if (!response.ok) throw new Error(result.error?.message || 'Couldn’t queue these videos.');
    if (!Number.isInteger(result.processed) || result.processed < 0 || result.processed > batch.length ||
        (result.processed < batch.length && !result.message)) throw new Error('Invalid queue response.');
    processed += result.processed;
    if (processed && mode === 'up_next') mode = 'background';
    if (result.queued || result.joined) watchQueue?.postMessage('queued');
    progress(processed, result);
    if (!result.retry_after) {
      if (result.message) return;
      continue;
    }
    await new Promise(resolve => {
      const timer = setTimeout(finish, result.retry_after * 1000);
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      }
      signal.addEventListener('abort', finish, {once:true});
    });
  }
}

export const watchPageSize = 50;

// Metadata and exclusions can change the list after playback has started.
export function recommendationQueue(currentId, refresh, limit = 1) {
  const submitted = new Set([currentId]);
  let controller, previousNext;
  function stop() {
    controller?.abort();
  }
  function update(items, next) {
    stop();
    if (!limit) return;
    const upcoming = next && !next.local && next.id !== currentId ? next.id : null;
    const ids = new Set();
    if (upcoming && upcoming !== previousNext) ids.add(upcoming);
    for (const item of items.slice(0, limit)) {
      if (!item.local && !submitted.has(item.id)) ids.add(item.id);
    }
    if (!ids.size) return;
    const pending = [...ids];
    const mode = pending[0] === upcoming ? 'up_next' : 'background';
    controller = new AbortController();
    let accepted = 0;
    return queueVideos(pending, (processed, result) => {
      while (accepted < processed) submitted.add(pending[accepted++]);
      if (processed && mode === 'up_next') previousNext = upcoming;
      if (result.queued || result.joined) refresh();
    }, controller.signal, mode);
  }
  return {update, stop};
}
