// Sync only the activity chosen in Account. Player settings, credentials, replay
// counts, comment votes and telemetry are never part of a sync request.
const lists = new Set(['history', 'historyPaused', 'searchHistory', 'searchHistoryPaused',
  'saved', 'saved-cards', 'subscriptions']);
const video = /^(?:[a-zA-Z0-9_-]{11}|nv:(?:[a-z]{2})?[0-9]{1,18})$/;

export function syncKey(key) {
  return lists.has(key) || /^(position|rating|posts):/.test(key);
}

function validText(value, max) {
  return typeof value === 'string' && value.trim() && !/[\0\ud800-\udfff]/u.test(value) && value.length <= max;
}

function sequence(value) {
  return Array.isArray(value) ? value : [];
}

export function savedChange(id, card) {
  const change = {kind:'saved', video_id:id};
  if (!validText(card?.title, 1000) || !validText(card?.channel, 1000)) return change;
  const preview = {title:card.title, channel:card.channel};
  for (const key of ['channel_id', 'uploader_id']) {
    if (validText(card[key], 1000)) preview[key] = card[key];
  }
  for (const key of ['unknown_channel', 'is_short']) {
    if (typeof card[key] === 'boolean') preview[key] = card[key];
  }
  for (const key of ['duration', 'timestamp', 'view_count']) {
    if (Number.isFinite(card[key]) && Math.abs(card[key]) < 2 ** 63) preview[key] = card[key];
  }
  return {...change, preview};
}

export function commentChange(video_id, {id, parent, text, timestamp}) {
  return {kind:'comment', video_id, id, parent, text, timestamp};
}

// Initial upload is a separate, explicit choice. Skip malformed legacy entries.
export function importItems(data, comments) {
  const items = [];
  for (const id of sequence(data.history).slice().reverse()) {
    if (typeof id === 'string' && video.test(id)) items.push({kind:'watch', video_id:id});
  }
  for (const query of sequence(data.searchHistory).slice(0, 100).reverse()) {
    if (validText(query, 200)) items.push({kind:'search', query:query.trim()});
  }
  for (const channel of sequence(data.subscriptions)) {
    if (validText(channel, 512)) items.push({kind:'subscription', channel});
  }
  const cards = new Map(sequence(data['saved-cards']).map(card => [card?.id, card]));
  for (const id of sequence(data.saved)) {
    if (typeof id === 'string' && video.test(id)) items.push(savedChange(id, cards.get(id)));
  }
  for (const [key, value] of Object.entries(data)) {
    const video_id = key.slice(key.indexOf(':') + 1);
    if (!video.test(video_id)) continue;
    if (key.startsWith('position:') && Number.isFinite(value) && value > 0 && value < 1e9) {
      items.push({kind:'progress', video_id, seconds:value});
    }
    if (key.startsWith('rating:') && (value === 1 || value === -1)) {
      items.push({kind:'rating', video_id, value});
    }
    if (comments && key.startsWith('posts:')) {
      for (const post of sequence(value).slice().reverse()) {
        if (typeof post?.id === 'string' && /^[\w-]{1,128}$/.test(post.id) && post.id !== 'root' &&
            validText(post.parent, 512) && post.parent !== post.id && validText(post.text, 10000) &&
            Number.isFinite(post.timestamp) && post.timestamp >= 0 && post.timestamp < 1e12) {
          items.push(commentChange(video_id, post));
        }
      }
    }
  }
  for (const [key, history] of [['historyPaused', 'watch'], ['searchHistoryPaused', 'search']]) {
    if (data[key] === true) items.push({kind:'pause', history, paused:true});
  }
  return items;
}

export function activityData(items) {
  const data = {history:[], searchHistory:[], subscriptions:[], saved:[], 'saved-cards':[]};
  for (const item of items) {
    const id = item.video_id;
    switch (item.kind) {
      case 'watch': data.history.push(id); break;
      case 'search': data.searchHistory.push(item.query); break;
      case 'pause': data[item.history === 'watch' ? 'historyPaused' : 'searchHistoryPaused'] = item.paused; break;
      case 'progress': data['position:' + id] = item.seconds; break;
      case 'rating': data['rating:' + id] = item.value; break;
      case 'subscription': data.subscriptions.push(item.channel); break;
      case 'saved':
        data.saved.push(id);
        if (item.preview) data['saved-cards'].push({...item.preview, id});
        break;
      case 'comment':
        (data['posts:' + id] ??= []).push({id:item.id, parent:item.parent, text:item.text, timestamp:item.timestamp,
          author:'@You', local:true, avatar:'/static/avatar.svg'});
        break;
    }
  }
  data.history.reverse();
  data.searchHistory.reverse();
  for (const key of Object.keys(data)) {
    if (key.startsWith('posts:')) data[key].sort((a, b) => b.timestamp - a.timestamp);
  }
  return data;
}

export function* batches(items) {
  let batch = [], size = 0;
  const encoder = new TextEncoder();
  for (const item of items) {
    const bytes = encoder.encode(JSON.stringify(item)).length + 1;
    if (batch.length && (batch.length >= 500 || size + bytes > 480000)) {
      yield batch;
      batch = [];
      size = 0;
    }
    size += bytes;
    batch.push(item);
  }
  if (batch.length) yield batch;
}
