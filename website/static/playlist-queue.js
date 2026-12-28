import { shuffle } from './ranking.js';

// Keep the starting entry and a Park–Miller seed in the watch links so every
// page can rebuild the same queue without saving a playlist preference.
const modulus = 2147483647;

export function shuffleKey(first) {
  return first.entry_id + '-' + (1 + Math.floor(Math.random() * (modulus - 1)));
}

export function playbackQueue(playlist, key) {
  const match = /^(\d{1,19})-(\d{1,10})$/.exec(key);
  if (!match || Number(match[2]) < 1 || Number(match[2]) >= modulus) return playlist;
  const first = playlist.items.find(item => item.entry_id === Number(match[1]));
  if (!first) return playlist;

  // Downloads can change the saved sort order between videos.
  const rest = playlist.items.filter(item => item !== first).sort((a, b) => a.entry_id - b.entry_id);
  let seed = Number(match[2]);
  const random = () => {
    seed = seed * 48271 % modulus;
    return seed / modulus;
  };
  const order = [first, ...shuffle(rest, random)];
  const index = order.indexOf(playlist.items[playlist.index]);
  const items = order.map(item => ({...item, url:item.url + '&shuffle=' + key}));
  return {...playlist, items, index};
}
