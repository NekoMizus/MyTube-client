import { api } from './client.js';
import { runJob } from './jobs.js';
import { $, button, el, menuItem, modal, toast } from './ui.js';

export function storageMenu(item) {
  if (!document.body.hasAttribute('data-admin')) return [];
  return [menuItem('storage', 'Set storage', () => setStorage('video', item.id, item.title))];
}

function videos(count) {
  return count.toLocaleString() + (count === 1 ? ' video' : ' videos');
}

export async function setStorage(kind, target, title) {
  const selected = kind === 'selection';
  const path = selected ? '/admin/storage/selection' : '/admin/storage/' + kind + '/' + encodeURIComponent(target);
  const selection = selected ? {video_ids:target} : {};
  const status = el('p', 'secondary', 'Loading storage labels…');
  status.setAttribute('role', 'status');
  const form = el('form', 'storage-form', el('strong', '', title), status);
  modal('Set storage', form);
  try {
    const response = selected ? await api(path + '/options', {method:'POST', json:selection}) : await api(path);
    const {locations, total, current, error} = await response.json();
    if (!response.ok) {
      status.textContent = error?.message || 'Couldn’t load storage labels.';
      return;
    }
    if (!total) {
      status.textContent = 'There are no videos to assign yet.';
      return;
    }
    if (!locations.length) {
      status.textContent = 'Add a labeled directory in the admin panel first.';
      form.append(menuItem('settings', 'Manage storage', '/settings/storage'));
      return;
    }
    const select = el('select');
    select.required = true;
    select.append(new Option('Choose storage…', ''), new Option('Default library', '0'));
    for (const {id, label} of locations) select.append(new Option(label, id));
    select.value = current ?? '';
    const apply = button('Set storage', null, 'pill blue');
    const update = () => {
      apply.disabled = !select.value || Number(select.value) === current;
    };
    select.onchange = update;
    update();
    const scope = selected ? videos(total) : kind === 'video' ? 'this video' : videos(total) + ' in this ' + kind;
    status.textContent = 'Set storage for ' + scope + ' across the shared library. ' +
      'MyTube moves existing files and saves later downloads there.';
    form.append(el('label', '', 'Storage label', select), apply);
    if (form.isConnected && $('#dialog').open) select.focus();
    form.onsubmit = async event => {
      event.preventDefault();
      if (apply.disabled) return;
      apply.disabled = select.disabled = true;
      status.textContent = 'Submitting…';
      const label = select.selectedOptions[0].text;
      const destination = Number(select.value);
      try {
        const job = await runJob(path, {...selection, id:destination}, {waiting:({id}) => {
          status.textContent = 'Job #' + id + ' is in the download queue. You can close this window.';
        }});
        if (job.ok) {
          if (form.isConnected) $('#dialog').close();
          toast('Storage set to ' + label + ' for ' + videos(job.result.processed));
          if (kind === 'video') {
            const detail = {id:target, unlabeled:destination === 0};
            window.dispatchEvent(new CustomEvent('videostoragechange', {detail}));
          }
          return;
        }
        status.textContent = job.error || 'Couldn’t set storage. Check your download queue.';
      } catch {
        status.textContent = 'Connection lost. Check your download queue before retrying.';
      }
      select.disabled = false;
      update();
    };
  } catch {
    status.textContent = 'Couldn’t load storage labels. Check your connection and try again.';
  }
}
