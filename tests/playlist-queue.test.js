import assert from 'node:assert/strict';
import test from 'node:test';
import { playbackQueue, shuffleKey } from '../website/static/playlist-queue.js';

const items = [4, 3, 1, 2].map(entry_id => {
  const id = entry_id === 4 ? '1' : String(entry_id);
  return {entry_id, id, url:'/watch?v=' + id + '&list=test&entry=' + entry_id};
});
const playlist = {items, index:2};
const entries = queue => queue.items.map(item => item.entry_id);

test('shuffle plays each occurrence once and leaves the saved order and links intact', () => {
  const saved = structuredClone(playlist);
  const queue = playbackQueue(playlist, shuffleKey(items[2]));
  assert.equal(queue.index, 0);
  assert.equal(queue.items[0].entry_id, 1);
  assert.deepEqual(entries(queue).sort(), [1, 2, 3, 4]);
  assert.deepEqual(playlist, saved);
});

test('watch links keep the same queue and current entry even if the saved sort changes', () => {
  const queue = playbackQueue(playlist, '3-123456');
  const reversed = items.slice().reverse();
  for (const [i, item] of queue.items.entries()) {
    const params = new URL(item.url, 'https://example.org').searchParams;
    const current = reversed.findIndex(row => row.entry_id === Number(params.get('entry')));
    const next = playbackQueue({items:reversed, index:current}, params.get('shuffle'));
    assert.deepEqual(next.items, queue.items);
    assert.equal(next.index, i);
  }
  assert.notDeepEqual(entries(queue), entries(playbackQueue(playlist, '3-1')));
});

test('turning shuffle off, invalid seeds and removed starting entries use the saved order', () => {
  for (const key of [null, '', '3-0', '3-2147483647', '3-1&play=1', '9-456']) {
    assert.equal(playbackQueue(playlist, key), playlist);
  }
});
