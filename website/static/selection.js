import { refresh } from './availability.js';
import { choosePlaylist } from './browse.js';
import { queueVideos } from './jobs.js';
import { setStorage } from './set-storage.js';
import { $, button, el, icon, modal } from './ui.js';

function missing(items) {
  return [...new Set(items.filter(item => !item.local).map(item => item.id))];
}

function download(items, scope) {
  const ids = missing(items);
  const dialog = $('#dialog');
  const status = el('p', '', ids.length.toLocaleString() + (ids.length === 1 ? ' video' : ' videos') + ' ' + scope + '.');
  status.setAttribute('role', 'status');
  const hint = el('p', 'secondary', 'Already downloaded videos and repeats are skipped. Each new job counts toward your download limits.');
  const queue = el('a', '', 'Download queue');
  queue.href = '/settings/queue';
  queue.target = '_blank';
  const close = button('Cancel', () => dialog.close(), 'pill');
  const start = button('Download', submit, 'pill blue');
  const actions = el('div', 'selection-actions', queue, close, start);
  modal('Queue downloads', el('div', 'selection-dialog', status, hint, actions));

  async function submit() {
    const controller = new AbortController();
    dialog.addEventListener('close', () => controller.abort(), {once:true});
    start.remove();
    close.textContent = close.ariaLabel = 'Stop adding';
    close.focus();
    status.textContent = 'Queuing videos…';
    hint.textContent = 'Keep this window open to add all videos. Jobs already submitted will continue if you close it.';
    let queued = 0, joined = 0, cached = 0;
    try {
      await queueVideos(ids, (processed, result) => {
        queued += result.queued;
        joined += result.joined;
        cached += result.cached;
        status.textContent = processed.toLocaleString() + ' of ' + ids.length.toLocaleString() + ' processed. ' +
          queued.toLocaleString() + ' queued, ' + joined.toLocaleString() + ' already queued, ' +
          cached.toLocaleString() + ' already downloaded.';
        if (result.retry_after) status.append(' Waiting for space in the queue…');
        else if (result.message) hint.textContent = result.message;
        else if (processed === ids.length) hint.textContent = 'You can close this window. Check the download queue for progress.';
        refresh();
      }, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      status.textContent = error.message;
      hint.textContent = 'Check the download queue before retrying.';
    }
    close.textContent = close.ariaLabel = 'Done';
  }
}

// Keep selection on the records, independent of pagination, sorting and repeated playlist entries.
export function setupSelection(container, controls, allItems, channel = false) {
  const selected = new Set();
  const records = new WeakMap();
  let visible = allItems();
  const chosen = () => allItems().filter(item => selected.has(item));
  const select = button('Select videos', () => toggle(true), 'pill', icon('check-circle'), 'Select videos');
  const everything = button('Download all', () => download(allItems(), channel ?
    'from this channel across all sources, including Shorts' : 'from this playlist'), 'pill', icon('download'), 'Download all');
  everything.disabled = !missing(visible).length;
  if (everything.disabled) everything.title = 'All videos are downloaded';
  if ($('#create')) controls.append(everything);
  controls.append(select);

  const count = el('strong');
  count.setAttribute('role', 'status');
  const check = el('input');
  check.type = 'checkbox';
  const group = el('label', '', check, 'Select all');
  if (channel) group.title = check.ariaLabel = 'Select all videos in this tab';
  const clear = button('Clear selection', () => {
    selected.clear();
    syncRows();
  }, 'pill', 'Clear');
  const cancel = button('Cancel selection', () => toggle(false), 'circle', icon('close'));
  const actions = [];
  const downloadSelected = button('Download selected', () => download(chosen(), 'from your selection'),
    'pill', icon('download'), 'Download');
  if ($('#create')) actions.push(downloadSelected);
  actions.push(button('Add to playlist', () => choosePlaylist({video_ids:chosen().map(item => item.id)}),
    'pill', icon('save'), 'Add to playlist'));
  if (document.body.hasAttribute('data-admin')) actions.push(button('Set storage', () => {
    setStorage('selection', [...new Set(chosen().map(item => item.id))], 'Selected videos');
  }, 'pill', icon('storage'), 'Set storage'));
  const bar = el('div', 'selection-bar', count, group, clear, cancel, el('div', 'selection-actions', ...actions));
  bar.hidden = true;
  container.before(bar);
  check.onchange = () => {
    for (const item of visible) {
      if (check.checked) selected.add(item);
      else selected.delete(item);
    }
    syncRows();
  };

  function update() {
    const size = selected.size;
    const here = visible.reduce((n, item) => n + Number(selected.has(item)), 0);
    count.textContent = size.toLocaleString() + ' selected';
    check.disabled = !visible.length;
    check.checked = here > 0 && here === visible.length;
    check.indeterminate = here > 0 && here < visible.length;
    clear.disabled = !size;
    for (const action of actions) action.disabled = !size;
    downloadSelected.disabled = ![...selected].some(item => !item.local);
    downloadSelected.title = size && downloadSelected.disabled ? 'Already downloaded' : 'Download selected';
  }

  function syncRows() {
    for (const row of container.children) {
      const input = row.querySelector('.video-choice input');
      if (input) input.checked = selected.has(records.get(row));
    }
    update();
  }

  function toggle(active) {
    bar.hidden = !active;
    controls.hidden = active;
    container.classList.toggle('selecting', active);
    if (!active) selected.clear();
    for (const row of container.children) showChoice(row, records.get(row));
    update();
    (active ? check : select).focus();
  }

  function showChoice(row, item) {
    if (!item) return;
    row.querySelector('.video-choice')?.remove();
    for (const child of row.children) child.inert = !bar.hidden;
    if (bar.hidden) return;
    const input = el('input');
    input.type = 'checkbox';
    input.ariaLabel = 'Select ' + item.title;
    input.checked = selected.has(item);
    input.onchange = () => {
      if (input.checked) selected.add(item);
      else selected.delete(item);
      update();
    };
    row.append(el('label', 'video-choice', input));
  }

  return {
    bind(row, item) {
      records.set(row, item);
      if (!bar.hidden) showChoice(row, item);
    },
    section(items) {
      visible = items;
      if (!bar.hidden) update();
    }
  };
}
