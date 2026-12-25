import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.document = {body:{dataset:{user:'2', csrf:'session proof'}}};
globalThis.BroadcastChannel = undefined;
const {downloadJob, runJob, queueVideos, recommendationQueue} = await import('../website/static/jobs.js');

test('Send the storage label ID to the selected playlist and poll the shared queue', async t => {
  const path = '/admin/storage/playlist/ytPL1';
  const requests = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    requests.push([url, options.method, options.body]);
    return options.method === 'POST'
      ? Response.json({id:17}, {status:202, headers:{'Retry-After':'0.001'}})
      : Response.json({state:'done', result:{processed:3}});
  });
  const job = await runJob(path, {id:1});
  assert.equal(job.result.processed, 3);
  assert.deepEqual(requests, [['/api/v1' + path, 'POST', '{"id":1}'], ['/api/v1/jobs/17', 'GET', undefined]]);
});

test('Poll a queued download with the API session header until its terminal state', async t => {
  const requests = [];
  const replies = [
    Response.json({id:17}, {status:202, headers:{'Retry-After':'0.001'}}),
    Response.json({id:17, state:'running', downloaded:true}, {headers:{'Retry-After':'0.001'}}),
    Response.json({id:17, state:'done', result:{video_id:'nv:sm9'}})
  ];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push({path, options});
    return replies.shift();
  });
  const updates = [];
  const task = {kind:'video', video_id:'nv:sm9'};
  const response = await downloadJob(task, {waiting:job => updates.push(job)});
  assert.equal(response.result.video_id, task.video_id);
  assert.deepEqual(requests.map(r => r.path), ['/api/v1/downloads', '/api/v1/jobs/17', '/api/v1/jobs/17']);
  assert.equal(requests[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[0].options.body), task);
  assert.equal(updates[1].downloaded, true);
  for (const {options} of requests) {
    assert.equal(options.headers['X-CSRF-Token'], 'session proof');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'error');
  }
});

test('Polling stops with a clear message when the queued job disappears', async t => {
  const replies = [
    Response.json({id:17}, {status:202, headers:{'Retry-After':'0.001'}}),
    Response.json({error:{message:'Not Found'}}, {status:404})
  ];
  t.mock.method(globalThis, 'fetch', () => replies.shift());
  const result = await downloadJob({kind:'video', video_id:'nv:sm9'});
  assert.deepEqual(result, {ok:false, status:404, error:'This job is no longer in the queue.'});
});

test('Cached, denied and failed jobs preserve their distinct results', async t => {
  const replies = [
    Response.json({cached:true, result:{channel_id:'A'}}),
    Response.json({error:{message:'Quota'}}, {status:429}),
    Response.json({id:4}, {status:202, headers:{'Retry-After':'0.001'}}),
    Response.json({id:4, state:'failed', status:502, error:{message:'Failed'}})
  ];
  t.mock.method(globalThis, 'fetch', () => replies.shift());
  const task = {kind:'channel', channel:'@test'};
  assert.equal((await downloadJob(task)).result.channel_id, 'A');
  assert.equal((await downloadJob(task)).error, 'Quota');
  const failure = await downloadJob(task);
  assert.equal(failure.ok, false);
  assert.equal(failure.status, 502);
  assert.equal(failure.error, 'Failed');
});

test('Bulk downloads resume after a partial batch and stop at a configured limit', async t => {
  const ids = Array.from({length:260}, (_, i) => 'nv:sm' + (i + 1));
  const sent = [];
  const replies = [
    {processed:5, queued:5, retry_after:0.001, message:'Wait'},
    {processed:250, queued:250},
    {processed:0, message:'Account limit reached'}
  ];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, '/api/v1/downloads/batch');
    assert.equal(options.method, 'POST');
    sent.push(JSON.parse(options.body).video_ids);
    return Response.json(replies.shift());
  });
  const progress = [];
  await queueVideos(ids, count => progress.push(count), new AbortController().signal);
  assert.deepEqual(progress, [5, 255, 255]);
  assert.deepEqual(sent, [ids.slice(0, 250), ids.slice(5, 255), ids.slice(255)]);
});

test('Closing the dialog during a queue wait stops further batches', async t => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    Response.json({processed:0, retry_after:60, message:'Wait'}));
  const task = queueVideos(['nv:sm9'], () => queueMicrotask(() => controller.abort()), controller.signal);
  await assert.rejects(task, {name:'AbortError'});
  assert.equal(fetch.mock.callCount(), 1);
});

test('Watch queues one recommendation by default and none at zero', async t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({processed:1, queued:1});
  });
  const items = [{id:'next'}, {id:'other'}];
  await recommendationQueue('current', t.mock.fn()).update(items, items[0]);
  await recommendationQueue('current', t.mock.fn(), 0).update(items, {id:'playlist-next'});
  assert.deepEqual(sent, [{mode:'up_next', video_ids:['next']}]);
});

test('Watch queues only missing videos on the first page and prioritizes playlist Up next', async t => {
  const items = Array.from({length:260}, (_, i) => ({id:'nv:sm' + (i + 1)}));
  const sent = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    const body = JSON.parse(options.body);
    sent.push(body);
    const processed = sent.length === 1 ? 5 : body.video_ids.length;
    const wait = sent.length === 1 ? {message:'Wait', retry_after:0.001} : {};
    return Response.json({processed, queued:processed, ...wait});
  });
  const refresh = t.mock.fn();
  const queue = recommendationQueue('current', refresh, 50);
  const next = {id:'playlist-next'};
  const list = [{id:'current'}, {id:'cached', local:true}, ...items];
  await queue.update(list, next);
  await queue.update(list, next);
  const ids = [next.id, ...items.slice(0, 48).map(item => item.id)];
  assert.deepEqual(sent, [
    {mode:'up_next', video_ids:ids},
    {mode:'background', video_ids:ids.slice(5)}
  ]);
  assert.equal(refresh.mock.callCount(), 2);
  // A metadata update can promote a queued suggestion and introduce new videos.
  await queue.update([items[0], {id:'new'}, ...items.slice(1)], items[0]);
  assert.deepEqual(sent[2], {mode:'up_next', video_ids:[items[0].id, 'new', items[48].id]});
  await queue.update([{id:'another'}], {id:'cached', local:true});
  assert.deepEqual(sent[3], {mode:'background', video_ids:['another']});
});

test('Returning to Watch resumes only the unsubmitted videos after a queue wait', async t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', (url, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json(sent.length === 1
      ? {processed:1, joined:1, retry_after:60, message:'Wait'}
      : {processed:1, queued:1});
  });
  const queue = recommendationQueue('current', () => queueMicrotask(queue.stop), 2);
  const items = [{id:'next'}, {id:'other'}];
  await assert.rejects(queue.update(items, items[0]), {name:'AbortError'});
  await queue.update(items, items[0]);
  assert.deepEqual(sent, [
    {mode:'up_next', video_ids:['next', 'other']},
    {mode:'background', video_ids:['other']}
  ]);
});
