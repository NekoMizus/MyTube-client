// Home already supplies one eligible card per video, in recommendation order.
const newest = (a,b) => (b.timestamp || 0) - (a.timestamp || 0);
const mostViewed = (a,b) => (b.view_count || 0) - (a.view_count || 0);
const fewest = field => (a,b) => (a[field] ?? Infinity) - (b[field] ?? Infinity);

function music(item) {
  return [item.topic, ...(item.tags || [])].some(term =>
    term && /^(music|music video|音楽)$/i.test(term.normalize('NFKC').trim()));
}

export function homeBlocks(blocks, {recent, byId, position, creator, subscribed, plays}) {
  const history = new Map(recent.map((id, index) => [id, index]));
  const counts = new Map();
  const rows = new Map();
  const shorts = blocks.block_shorts?.mode;
  const include = item => !item.is_short || (shorts && (shorts !== 'unwatched' || !history.has(item.id)));

  function count(item) {
    if (!counts.has(item)) counts.set(item, history.has(item.id) ? plays(item.id) : 0);
    return counts.get(item);
  }

  const byPlays = (a,b) => count(b) - count(a);
  const byHistory = (a,b) => history.get(a.id) - history.get(b.id);
  const order = {
    latest:newest, popular:mostViewed, small:fewest('channel_follower_count'), low_views:fewest('view_count'),
    recent:byHistory, oldest:(a,b) => byHistory(b,a), plays:byPlays, listens:byPlays, least:(a,b) => byPlays(b,a)
  };

  // Reserve enough regular recommendations to reach each block before
  // removing its picks from the grid. Never reserve a single-card row.
  let selection;
  function select(items) {
    if (selection) return selection;
    const featured = new Set();
    let remaining = items.filter(item => !item.is_short).length;
    // A Shorts-only library still needs a browsable grid.
    if (!remaining) {
      selection = {featured, regular:() => true, total:items.length};
      return selection;
    }
    const followed = new Set();
    if (blocks.block_creators || blocks.block_subscriptions) {
      for (const item of items) if (subscribed(item)) followed.add(item);
    }
    const known = new Set();
    if (blocks.block_creators) {
      for (const id of recent) {
        const item = byId.get(id);
        if (item) known.add(creator(item));
      }
      for (const item of followed) known.add(creator(item));
    }

    function pick(key, matches) {
      const block = blocks[key];
      if (!block) return;
      const short = key === 'block_shorts';
      const available = remaining - position(rows.size);
      const limit = short ? 8 : Math.min(8, available);
      if (available < 0 || limit < 2) return;
      const pool = items.filter(item => !!item.is_short === short &&
        !featured.has(item) && matches(item) && (block.mode !== 'unwatched' || !history.has(item.id)));
      if (order[block.mode]) pool.sort(order[block.mode]);
      const picks = [];
      for (const item of pool) {
        if (key === 'block_creators') {
          const owner = creator(item);
          if (!owner || known.has(owner)) continue;
          known.add(owner);
        }
        picks.push(item);
        if (picks.length === limit) break;
      }
      if (picks.length < 2) return;
      rows.set(key, picks);
      for (const item of picks) featured.add(item);
      if (!short) remaining -= picks.length;
    }

    pick('block_shorts', () => true);
    pick('block_music', music);
    pick('block_again', item => history.has(item.id));
    pick('block_creators', () => true);
    pick('block_subscriptions', item => followed.has(item));
    selection = {featured, regular:item => !item.is_short && !featured.has(item), total:remaining};
    return selection;
  }

  // Positions count regular cards across all loaded batches.
  function between(start, end) {
    return Array.from(rows, ([key, items], index) => ({key, items, after:position(index)}))
      .filter(row => row.after > start && row.after <= end);
  }

  return {include, select, between, count};
}

// Manual pages start a new grid. Use the end of a small page when
// three complete lines span several pages.
export function blockPosition(columns, pageSize, infinite) {
  const gap = columns * 3;
  if (infinite) return index => (index + 1) * gap;
  const perPage = Math.floor(pageSize / gap);
  if (!perPage) return index => (index + 1) * Math.ceil(gap / pageSize) * pageSize;
  return index => Math.floor(index / perPage) * pageSize + (index % perPage + 1) * gap;
}
