import assert from 'node:assert/strict';
import test from 'node:test';
import { blockPosition, homeBlocks } from '../website/static/home-blocks.js';
import { homePages, rankedHomePages } from '../website/static/ranking.js';
import { estimatedPlays } from '../website/static/replays.js';

const video = (id, channel = id, fields = {}) => ({id, channel, ...fields});
const viewer = {
  recent:[], position:blockPosition(3, 50, true), creator:item => item.channel, subscribed:() => false,
  plays:() => assert.fail('unexpected access to replay data')
};

function build(modes, items, state = {}) {
  const settings = Object.fromEntries(Object.entries(modes).map(([name, mode]) => ['block_' + name, {mode}]));
  return homeBlocks(settings, {...viewer, ...state, byId:new Map(items.map(item => [item.id, item]))});
}

function rows(modes, items, state) {
  // Leave room for every block without adding eligible creators.
  const candidates = items.concat(Array.from({length:50}, (_, i) => video('extra'+i, null)));
  const blocks = build(modes, candidates, state);
  blocks.select(candidates.filter(blocks.include));
  return Object.fromEntries(blocks.between(0, Infinity).map(row => [row.key, row.items]));
}

test('Listening estimates need at least half the video, even when one section loops', () => {
  function estimate(values) {
    return estimatedPlays({get:key => key === 'replays:music' && values}, 'music');
  }
  const samples = Array(120).fill(0);
  samples.fill(100, 0, 59);
  assert.equal(estimate(samples), 0);
  samples[59] = 3;
  assert.equal(estimate(samples), 3);
  assert.equal(estimate(Array(121).fill(2)), 2);
  for (const invalid of [null, [], [1], Array(120).fill(-1), Array(120).fill('1'), Array(721).fill(4)]) {
    assert.equal(estimate(invalid), 0);
  }
});

test('Music recognizes topics and tags, counts only saved history and can ignore listens', () => {
  const song = video('a', 'artist', {topic:'Music'});
  const track = video('b', 'band', {tags:[' ＭＵＳＩＣ ']});
  const other = video('c', 'dj', {tags:['音楽']});
  const items = [song, track, other, video('d', 'Music'), video('e', 'dj', {topic:'Music', is_short:true})];
  const state = {recent:['a','b'], plays:id => ({a:1, b:4, c:100})[id]};
  assert.deepEqual(rows({music:'listens'}, items, state).block_music, [track, song, other]);
  assert.deepEqual(rows({music:'least'}, items, state).block_music, [other, song, track]);
  assert.deepEqual(rows({music:'home'}, items, {recent:['a','b']}).block_music, [song, track, other]);
  assert.deepEqual(rows({music:'listens'}, items).block_music, [song, track, other]);
});

test('Watch again follows browser history, skips missing items and shares no cards with music', () => {
  const a = video('a'), b = video('b'), song = video('c', 'a', {topic:'Music'});
  const track = video('d','b',{topic:'Music'});
  const items = [a,b,song,track];
  const state = {recent:['b','missing','c','a'], plays:id => id === 'a' ? 2 : 1};
  assert.deepEqual(rows({music:'home', again:'recent'}, items, state), {block_music:[song,track], block_again:[b,a]});
  assert.deepEqual(rows({again:'oldest'}, items, state).block_again, [a,song,b]);
  assert.equal(rows({again:'plays'}, items, state).block_again[0], a);
  assert.deepEqual(rows({again:'recent'}, items), {});
});

test('Discover skips subscriptions, unknown creators and watched channels, including hidden Shorts', () => {
  const watched = video('w', 'known', {is_short:true});
  const first = video('first', 'one', {channel_follower_count:250, view_count:1});
  const smaller = video('small', 'two', {channel_follower_count:10, view_count:12});
  const unknown = video('unknown');
  const items = [watched, video('other','known'), video('followed','sub'), video('no-name',null),
    unknown, first, video('repeat','one'), smaller];
  const state = {recent:['w'], subscribed:item => item.channel === 'sub'};
  assert.deepEqual(rows({creators:'small'}, items, state).block_creators, [smaller,first,unknown]);
  assert.deepEqual(rows({creators:'low_views', shorts:'unwatched'}, items, state).block_creators, [first,smaller,unknown]);
});

test('Shorts stay separate and their switch and unwatched filter apply before paging', () => {
  const short = video('a','sub',{is_short:true, view_count:3});
  const other = video('b','sub',{is_short:true, view_count:19});
  const regular = video('c','sub',{timestamp:20}), latest = video('d','sub',{timestamp:30});
  const items = [short,other,regular,latest];
  const state = {recent:['a','d'], subscribed:item => item.channel === 'sub'};
  assert.deepEqual(rows({shorts:'popular',subscriptions:'latest'}, items, state),
    {block_shorts:[other,short],block_subscriptions:[latest,regular]});
  assert.deepEqual(rows({shorts:'unwatched',subscriptions:'unwatched'}, items, state),
    {});
  const off = build({}, items, state);
  assert.deepEqual(items.filter(off.include), [regular,latest]);
});

test('Five enabled blocks interrupt every third line across batch boundaries', () => {
  const items = Array.from({length:120}, (_, i) => video(i+1, i+1, {is_short:i<8, topic:i<16?'Music':''}));
  for (const size of [1,5,50]) {
    const blocks = build({shorts:'home',music:'home',again:'recent',creators:'home',subscriptions:'home'},
      items, {recent:items.slice(16,24).map(item => item.id), subscribed:item => item.id > 112});
    const page = homePages(items, {page_size:size, shuffle_count:4}, () => 0);
    const get = n => page(n, blocks.include, null, false, blocks.select);
    const first = get(1);
    assert.equal(first.items.length, size);
    assert.equal(first.pages, Math.ceil(80/size));
    const grid = Array.from({length:first.pages}, (_,i) => get(i+1).items).flat();
    const rows = blocks.between(0, grid.length);
    assert.deepEqual(rows.map(row => row.after), [9,18,27,36,45]);
    assert.ok(rows.every(row => row.items.length === 8));
    assert.deepEqual(blocks.between(5,10), [rows[0]]);
    assert.deepEqual(blocks.between(0,5), []);
    assert.deepEqual(new Set([...grid,...rows.flatMap(row => row.items)]), new Set(items));
    assert.deepEqual(grid, page(first.pages, blocks.include, null, true, blocks.select).items);
    assert.deepEqual(get(1), first);
  }
});

test('Sparse and excluded matches stay out of blocks without losing regular videos', () => {
  const items = Array.from({length:20}, (_, i) => video(i, i, {topic:i<2?'Music':''}));
  const blocks = build({music:'home',again:'recent'}, items, {recent:[3]});
  const page = homePages(items, {page_size:5});
  const result = page(4, item => item.id !== 0, null, true, blocks.select);
  assert.deepEqual(result.items, items.slice(1));
  assert.deepEqual(blocks.between(0,20), []);
});

test('Small libraries leave three grid rows before promoting any videos', () => {
  for (const size of [10,11]) {
    const items = Array.from({length:size}, (_, i) => video(i,i,{topic:'Music'}));
    const blocks = build({music:'home'}, items);
    const result = homePages(items, {page_size:50})(1, blocks.include, null, false, blocks.select);
    assert.equal(result.items.length, size === 10 ? 10 : 9);
    assert.equal(blocks.between(0,11).length, size === 10 ? 0 : 1);
  }
});

test('A Shorts-only library remains browsable even on a single-card page', () => {
  const items = [video('a','a',{is_short:true}), video('b','b',{is_short:true})];
  const blocks = build({shorts:'home'}, items);
  const page = homePages(items, {page_size:1});
  assert.deepEqual(page(2, blocks.include, null, true, blocks.select).items, items);
  assert.deepEqual(blocks.between(0,2), []);
});

test('Manual pages restart grid lines while infinite scroll counts across batches', () => {
  assert.deepEqual([0,1,2].map(blockPosition(3,5,false)), [10,20,30]);
  assert.deepEqual([0,1,2].map(blockPosition(3,20,false)), [9,18,29]);
  assert.deepEqual([0,1,2].map(blockPosition(1,5,true)), [3,6,9]);
});

test('Diversity finalizes promoted scores and block choices stay stable across manual page changes', () => {
  const items = Array.from({length:28}, (_, i) => video(String(i), i < 20 ? 'one' : 'two', {topic:'Music'}));
  const scores = new WeakMap();
  const state = {history:[], partial:new Set(), liked:new Set(), subscribed:new Set(), scores};
  const page = rankedHomePages(items, {page_size:12, shuffle_count:3, diversity:1, creator_penalty:1}, state, () => 0);
  function get(n) {
    const blocks = build({music:'home',again:'recent'}, items, {recent:['27','26']});
    const result = page(n, blocks.include, null, false, blocks.select);
    const rows = blocks.between((n-1)*12,n*12);
    return [...result.items, ...rows.flatMap(row => row.items)];
  }
  const first = get(1);
  assert.ok(scores.get(items[27]).points < 0);
  const all = [...first,...get(2)];
  assert.equal(new Set(all).size, 28);
  assert.deepEqual(first, get(1));
});
