import assert from 'node:assert/strict';
import test from 'node:test';
import { qualityLevels, preferredLevel, setupQuality } from '../website/static/quality.js';

test('Prepared files win over live encoding and levels never exceed the original', () => {
  const original = {height:1080, url:'full.mp4'};
  const small = {height:720, url:'small.webm'};
  const levels = qualityLevels([original, small, {height:1440}], [1080, 720, 480, 360, 240]);
  assert.deepEqual(levels.map(item => item.height), [1080, 720, 480, 360, 240]);
  assert.equal(levels[0], original);
  assert.equal(levels[1], small);
  assert.equal(preferredLevel(levels, 2160), original);
  assert.equal(preferredLevel(levels, 800), small);
  assert.equal(preferredLevel(levels, 144).height, 240);
  for (const invalid of [0, -1, null, '720', {}, 1.5]) assert.equal(preferredLevel(levels, invalid), null);
});

test('A manual choice survives shorter resolutions and Auto resets it', () => {
  let saved = 0;
  const storage = {get:() => saved, set:(key, value) => { assert.equal(key, 'quality'); saved = value; }};
  const video = {currentTime:13, paused:true};
  const load = (...heights) => setupQuality(video, {
    sources:heights.map(height => ({height, url:height + 'p'})), video:{}
  }, storage);
  const first = load(1080, 720, 360);
  first.select(first.choices[1][0]);
  assert.equal(video.src, '720p');
  assert.equal(load(480, 360).label, '480p');
  assert.equal(saved, 720);
  const next = load(2160, 1080, 720);
  assert.equal(next.label, '720p');
  assert.equal(video.src, '720p');
  next.select(null);
  assert.equal(video.src, '2160p');
  assert.equal(load(1080, 720).label, 'Auto (1080p)');
});
