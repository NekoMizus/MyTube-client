import assert from 'node:assert/strict';
import test from 'node:test';
import { browserData } from '../website/static/storage.js';
import { activityData, batches, importItems, syncKey } from '../website/static/sync-data.js';

const video = '11111111111';
const remote = 'nv:sm9';
const post = {id:'private-1', parent:'root', text:'Only me', timestamp:100};

test('Import includes only activity from this account and strips private card fields', () => {
  const entries = new Map([
    ['mytube:user:2:history', [video]], ['mytube:searchHistory', ['first account']],
    ['mytube:saved', [remote]], ['mytube:saved-cards', [
      {id:remote, title:'Remote', channel:'Test', is_short:true, duration:30, url:'ticket', avatar:'secret'},
      {id:video, title:'Deleted', channel:'Other'}
    ]],
    ['mytube:posts:' + video, [{...post, author:'secret', avatar:'secret'}]],
    ['mytube:replays:' + video, [5]], ['mytube:votes:' + video, {a:1}],
    ['mytube:bookmarks:' + video, [1]], ['mytube:volume', 0.25], ['mytube:sync-pending:old', ['secret']]
  ]);
  const storage = {length:entries.size, key:n => [...entries.keys()][n], getItem:k => JSON.stringify(entries.get(k))};
  const data = browserData(storage, '1');
  const items = [{kind:'search', query:'first account'},
    {kind:'saved', video_id:remote, preview:{title:'Remote', channel:'Test', duration:30, is_short:true}}];
  assert.deepEqual(importItems(data, false), items);
  assert.deepEqual(importItems(data, true), [...items, {kind:'comment', video_id:video, ...post}]);
  assert.deepEqual(importItems(browserData(storage, '2'), true), [{kind:'watch', video_id:video}]);
  for (const key of ['replays:', 'votes:', 'bookmarks:', 'volume', 'sync-generation', 'sync-pending:']) {
    assert.equal(syncKey(key), false);
  }
});

test('Oldest first changes restore the original lists, pause settings, positions and private replies', () => {
  const data = {history:[video, remote], historyPaused:true, searchHistory:['猫', 'two'], searchHistoryPaused:true,
    saved:[remote, video], 'saved-cards':[{id:remote, channel:'Test', title:'Demo'}], subscriptions:['@test', 'other'],
    ['position:' + video]:37.25, ['rating:' + video]:-1, ['rating:' + remote]:1};
  const reply = {...post, id:'private-2', parent:post.id, timestamp:101};
  const items = importItems({...data, ['posts:' + video]:[reply, post]}, true);
  assert.deepEqual(items.slice(0, 2), [{kind:'watch', video_id:remote}, {kind:'watch', video_id:video}]);
  assert.deepEqual(activityData(items), {...data, ['posts:' + video]:[reply, post].map(row =>
    ({...row, local:true, author:'@You', avatar:'/static/avatar.svg'}))});
  for (const key of Object.keys(data)) assert.equal(syncKey(key), true);
});

test('Ignore invalid legacy data without preventing valid entries from importing', () => {
  const data = {history:[1, '/path', video], searchHistory:[null, '   ', 'a'.repeat(201), ' test '],
    saved:[remote], 'saved-cards':[null, {id:remote, channel:'', title:true}], subscriptions:'broken',
    ['posts:' + video]:[null, {...post, id:'root'}, {...post, parent:post.id}, {...post, text:''}],
    ['position:' + video]:Infinity, ['rating:' + video]:0, 'rating:bad':1};
  assert.deepEqual(importItems(data, true), [{kind:'watch', video_id:video}, {kind:'search', query:'test'},
    {kind:'saved', video_id:remote}]);
});

test('Imports respect request byte and item limits while preserving order', () => {
  const items = Array.from({length:501}, (_, i) => ({kind:'search', query:String(i)}));
  assert.deepEqual([...batches(items)].map(group => group.length), [500, 1]);
  items.push(...Array.from({length:24}, (_, i) =>
    ({kind:'comment', video_id:video, ...post, id:String(i), text:'猫'.repeat(10000)})));
  const groups = [...batches(items)];
  assert.deepEqual(groups.flat(), items);
  for (const changes of groups) {
    const request = JSON.stringify({generation:'a'.repeat(32), merge:true, changes});
    assert.ok(Buffer.byteLength(request) <= 524288);
  }
  assert.deepEqual([...batches([])], []);
});
