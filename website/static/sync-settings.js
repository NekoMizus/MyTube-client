import { browserData } from './storage.js';
import { importItems } from './sync-data.js';
import { connected, disconnect, enable, erase, hasPending } from './sync.js';

const section = document.querySelector('#sync');
const find = name => section.querySelector('#sync-' + name);
const active = connected();
const connect = find('connect');
const status = find('status');
const confirm = find('confirm');
const remove = find('erase');
find('state').textContent = active ? 'On in this browser' : 'Off in this browser';
find('state').classList.toggle('allowed', active);
find('disconnect').hidden = !active;
remove.hidden = !document.body.dataset.sync;
if (connect) {
  connect.hidden = active;
  find('import').hidden = active;
  connect.onclick = () => change(async () => {
    const copy = find('copy');
    const items = copy.checked ?
      importItems(browserData(localStorage, document.body.dataset.user), copy.hasAttribute('data-comments')) : [];
    await enable(items);
  });
}
find('disconnect').onclick = () => {
  if (!hasPending() || window.confirm('Disconnect and discard changes that haven’t reached the server?')) {
    change(disconnect);
  }
};
remove.onclick = () => {
  remove.parentElement.hidden = true;
  confirm.hidden = false;
  find('cancel').focus();
};
find('cancel').onclick = () => {
  confirm.hidden = true;
  remove.parentElement.hidden = false;
  remove.focus();
};
find('delete').onclick = () => change(erase);
section.hidden = false;

async function change(operation) {
  const controls = section.querySelectorAll('button, input');
  for (const control of controls) control.disabled = true;
  status.textContent = 'Updating sync…';
  try {
    await operation();
    history.replaceState(null, '', '#sync');
    location.reload();
  } catch {
    status.textContent = 'Couldn’t finish syncing. Check browser storage and your connection, then reload to try again.';
    for (const control of controls) control.disabled = false;
  }
}
