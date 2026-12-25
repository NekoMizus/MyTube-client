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
  }
  return {
    ok:response.ok && job.state !== 'failed', status:job.status ?? response.status,
    error:job.error?.message, result:job.result
  };
}

// Each response commits a prefix. Send the remaining IDs only while the dialog is open.
export async function queueVideos(ids, progress, signal) {
  let processed = 0;
  while (processed < ids.length) {
    signal.throwIfAborted();
    const batch = ids.slice(processed, processed + 250);
    const response = await api('/downloads/batch', {method:'POST', json:{video_ids:batch}, signal});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || 'Couldn’t queue these videos.');
    if (!Number.isInteger(result.processed) || result.processed < 0 || result.processed > batch.length ||
        (result.processed < batch.length && !result.message)) throw new Error('Invalid queue response.');
    processed += result.processed;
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
