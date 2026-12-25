const warning = document.querySelector('#queue-warning');
let queue = document.querySelector('#queue');
let timer;
let pending = false;

function schedule() {
  timer = setTimeout(refresh, Number(queue.dataset.active) ? 2000 : 15000);
}

async function refresh() {
  clearTimeout(timer);
  if (document.hidden || pending) return;
  pending = true;
  try {
    const response = await fetch('/settings/queue?rows=1', {mode:'same-origin', redirect:'error'});
    if (!response.ok) throw new Error();
    const next = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('#queue');
    if (next.dataset.user !== document.body.dataset.user) return location.reload();
    warning.textContent = '';
    if (!queue.isEqualNode(next)) {
      queue.replaceWith(next);
      queue = next;
    }
  } catch {
    warning.textContent = 'Couldn’t refresh. Showing the last known status. Retrying…';
  } finally {
    pending = false;
    schedule();
  }
}

document.addEventListener('visibilitychange', refresh);
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
schedule();
