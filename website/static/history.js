// Read on each submission or play so changes in another tab apply immediately.
function createHistory(storage, key, {normalize, limit, onRemove}) {
  const history = key === 'history' ? 'watch' : 'search';
  const change = item => history === 'watch' ? {kind:history, video_id:item} : {kind:history, query:item};
  return {
    get recent() {
      const items = storage.get(key, []);
      return normalize ? items.map(normalize).filter(Boolean).slice(0, limit) : items;
    },
    get paused() { return storage.get(key + 'Paused', false) === true; },
    set paused(value) { storage.set(key + 'Paused', value, [{kind:'pause', history, paused:value}]); },
    record(value) {
      if (this.paused) return;
      const item = normalize ? normalize(value) : value;
      if (!item) return;
      const recent = this.recent;
      if (recent[0] === item) return;
      const next = [item, ...recent.filter(entry => entry !== item)];
      storage.set(key, limit ? next.slice(0, limit) : next, [change(item)]);
    },
    remove(item) {
      onRemove?.(item);
      storage.set(key, this.recent.filter(entry => entry !== item), [{...change(item), remove:true}]);
    },
    clear() {
      onRemove?.();
      storage.set(key, [], [{kind:'clear', history}]);
    }
  };
}

export function createWatchHistory(storage, onRemove) {
  return createHistory(storage, 'history', {onRemove});
}

export function createSearchHistory(storage) {
  return createHistory(storage, 'searchHistory', {
    limit:100,
    normalize(value) {
      if (typeof value !== 'string') return '';
      const query = value.trim();
      return query.length <= 200 && !query.includes('\0') ? query : '';
    }
  });
}
