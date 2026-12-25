import { api } from './client.js';
import { downloadJob } from './jobs.js';
import { $, el, icon, toast } from './ui.js';

function playlistCard(item) {
  const cover = el('span', 'list-cover', icon('save'));
  if (item.cover) {
    const image = el('img');
    image.alt = '';
    image.loading = 'lazy';
    image.src = item.cover;
    image.onerror = () => image.remove();
    cover.append(image);
  }
  if (item.total != null) {
    cover.append(el('span', 'list-count', icon('save'), item.total.toLocaleString() +
      (item.total === 1 ? ' video' : ' videos')));
  }
  const link = el('a', 'list-card', cover, el('h2', '', item.title));
  link.href = '/playlist?p=' + encodeURIComponent(item.id);
  if (item.creator) link.append(el('p', '', item.creator));
  link.append(el('small', '', item.imported ? 'View full playlist' : 'Import playlist'));
  return link;
}

export function setupChannelPlaylists(channel, updateSource, setNextPage) {
  const grid = $('#grid');
  const refresh = $('#get-playlists');
  const status = $('#playlist-status');
  const more = $('#show-more');
  let request, current;
  if (refresh) refresh.onclick = async () => {
    const source = updateSource();
    refresh.disabled = true;
    status.textContent = 'Looking for public playlists and saving covers…';
    try {
      const job = await downloadJob({kind:'channel', channel:source, action:'playlists'});
      if (!job.ok) throw new Error(job.error || 'Couldn’t get playlists.');
      const count = job.result.playlists;
      const message = count ? count.toLocaleString() + (count === 1 ? ' playlist found.' : ' playlists found.') :
        'No public playlists found on this channel.';
      if (request && (!current || current === source)) {
        show(current);
        status.textContent = message;
      } else toast(message);
    } catch (error) {
      const message = error.message || 'Check your connection and try again.';
      if (request && (!current || current === source)) status.textContent = message;
      else toast(message);
    } finally {
      refresh.disabled = false;
    }
  };

  function show(source) {
    request?.abort();
    more.disabled = false;
    current = source;
    status.textContent = '';
    status.hidden = source === undefined;
    if (refresh) refresh.hidden = status.hidden;
    request = null;
    if (status.hidden) return;
    request = new AbortController();
    const {signal} = request;
    const query = new URLSearchParams({limit:48});
    if (source) query.set('source', source);
    let offset = 0;
    grid.replaceChildren(el('p', 'directory-message', 'Loading playlists…'));
    setNextPage(null);
    more.textContent = 'Show more playlists';

    async function load(manual) {
      more.disabled = true;
      query.set('offset', offset);
      try {
        const response = await api('/channels/' + encodeURIComponent(channel) + '/playlists?' + query, {signal});
        if (!response.ok) throw new Error();
        const {items, pagination} = await response.json();
        if (signal.aborted) return;
        const cards = items.map(playlistCard);
        if (!offset) grid.replaceChildren();
        grid.append(...cards);
        if (manual) cards[0]?.focus({preventScroll:true});
        offset += items.length;
        if (!offset) grid.append(el('p', 'directory-message', refresh ?
          'Select Get playlists to find playlists this channel has created or shared publicly.' :
          'No playlists with downloaded videos yet.'));
        setNextPage(pagination.more ? load : null);
      } catch {
        if (signal.aborted) return;
        if (!offset) grid.replaceChildren();
        status.textContent = 'Couldn’t load playlists. Select Playlists to try again.';
        setNextPage(null);
      } finally {
        if (!signal.aborted) more.disabled = false;
      }
    }
    load(false);
  }
  return show;
}
