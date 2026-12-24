import { api } from './client.js';
import { accountPrefix } from './storage.js';
import { activityData, batches } from './sync-data.js';
import { sampleId } from './telemetry.js';

const {user, sync:generation} = document.body.dataset;
const prefix = accountPrefix(user);
const marker = prefix + 'sync-generation';
const pending = prefix + 'sync-pending:';
const queue = pending + generation + ':';
const path = '/me/sync';
let state = null;
let revision;
let serial = 0;
let sending;
let reading;
let started = false;
let interrupted = '';

export function connected() {
  try { return !!generation && localStorage.getItem(marker) === generation; }
  catch { return false; }
}

function notify(message) {
  const node = document.querySelector('#sync-status') || document.querySelector('#toast');
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  if (node.id === 'toast') setTimeout(() => { if (node.textContent === message) node.hidden = true; }, 6000);
}

export function disconnect() {
  localStorage.removeItem(marker);
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(pending)) localStorage.removeItem(key);
  }
  state = null;
}

export function hasPending() {
  return Object.keys(localStorage).some(key => key.startsWith(queue));
}

async function request(suffix = '', options = {}) {
  const response = await api(path + suffix, {...options, signal:AbortSignal.timeout(10000)});
  if (response.status === 409 && connected()) {
    disconnect();
    location.reload();
  }
  if (!response.ok) throw Object.assign(new Error('Sync request failed'), {status:response.status});
  return response.status === 204 ? null : response.json();
}

export async function enable(items) {
  // Make sure the browser can remember consent before creating server data.
  localStorage.setItem(marker + ':check', '1');
  localStorage.removeItem(marker + ':check');
  const result = await request('', {method:'PUT', json:{enabled:true}});
  if (String(result.user) !== user || !result.generation) throw new Error('Account changed');
  for (const changes of batches(items)) {
    await request('', {method:'PATCH', json:{generation:result.generation, merge:true, changes}});
  }
  localStorage.setItem(marker, result.generation);
}

export async function erase() {
  await request('', {method:'DELETE', json:{generation}});
  disconnect();
}

function nextPending() {
  // Keep private edits queued if comment access was revoked between pages.
  const comments = document.body.hasAttribute('data-sync-comments');
  return Object.keys(localStorage).filter(key => key.startsWith(queue) && (comments || !key.endsWith('-comment')))
    .sort()[0];
}

// Persist only unacknowledged edits, so page navigation and a lost response
// don't discard a search, pause, or final playback position.
async function drain() {
  while (connected()) {
    const key = nextPending();
    if (!key) return;
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    try {
      const changes = JSON.parse(raw);
      await request('', {method:'PATCH', json:{generation, changes, batch:key.slice(queue.length)}, keepalive:true});
    } catch (error) {
      // A rejected item (e.g. malformed old browser data) must not block future edits.
      if (!(error instanceof SyntaxError) && ![400, 413].includes(error.status)) throw error;
      notify('A change was invalid and could not be synced.');
      revision = null;
    }
    localStorage.removeItem(key);
  }
}

function flush() {
  if (!sending) {
    const work = navigator.locks ? navigator.locks.request(queue, drain) : drain();
    sending = work.finally(() => { sending = null; });
  }
  return sending;
}

export function write(key, value, changes) {
  if (!connected() || !state) return false;
  if (changes?.length) {
    // Preserve the order of edits made in the same millisecond.
    const id = Date.now() + '-' + String(++serial).padStart(10, '0') + '-' + sampleId() +
      (key.startsWith('posts:') ? '-comment' : '');
    localStorage.setItem(queue + id, JSON.stringify(changes));
    flush().catch(() => notify('Sync interrupted. Pending changes will retry when connected.'));
  }
  state[key] = structuredClone(value);
  return true;
}

export function read(key) {
  const value = state?.[key];
  return Array.isArray(value) ? structuredClone(value) : value;
}

async function snapshot(retries = 2) {
  const items = [];
  let after, version;
  do {
    const suffix = after ? '?after=' + after : revision ? '?since=' + revision : '';
    const page = await request(suffix);
    if (!page) return;
    if (String(page.user) !== user) throw new Error('Account changed');
    if (generation !== page.generation) {
      if (connected()) disconnect();
      location.reload();
      return;
    }
    if (version && version !== page.revision) {
      if (retries) return snapshot(retries - 1);
      throw new Error('Activity changed during sync');
    }
    items.push(...page.items);
    version = page.revision;
    after = page.next;
  } while (after);
  return {data:activityData(items), version};
}

async function refresh() {
  await flush();
  const start = serial;
  const result = await snapshot();
  const status = document.querySelector('#sync-status');
  if (interrupted && status?.textContent === interrupted) status.textContent = '';
  interrupted = '';
  if (!result || !connected() || start !== serial || nextPending()) return;
  const previous = state || {};
  state = result.data;
  revision = result.version;
  if (!started) return;
  // Reuse the same update hooks as local edits from another tab.
  const keys = new Set([...Object.keys(state), ...Object.keys(previous)]);
  for (const key of keys) {
    if (JSON.stringify(previous[key]) !== JSON.stringify(state[key])) {
      window.dispatchEvent(new StorageEvent('storage', {key:prefix + key}));
    }
  }
}

function update() {
  if (!reading && connected()) {
    reading = refresh().catch(error => {
      if (error.status === 401 || error.status === 403) {
        interrupted = 'Access changed. Reload to check your account and sync permissions.';
      } else {
        interrupted = state ? 'Sync interrupted. Retrying when connected.' : 'Couldn’t load synced activity. Reload to retry.';
      }
      notify(interrupted);
    }).finally(() => { reading = null; });
  }
  return reading;
}

export async function start() {
  window.addEventListener('storage', event => {
    if (event.key === marker || (!event.key && started)) {
      location.reload();
    } else if (event.key?.startsWith(queue) && !event.newValue) {
      update();
    }
  });
  try {
    // Another device may have erased the account copy while this browser was closed.
    if (!connected() && localStorage.getItem(marker)) disconnect();
  } catch { return; }
  if (!connected()) return;
  await update();
  started = true;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  window.addEventListener('online', update);
  window.addEventListener('pageshow', event => { if (event.persisted) update(); });
  setInterval(() => { if (!document.hidden) update(); }, 30000);
}
