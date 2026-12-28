import { api } from './client.js';

export function qualityLevels(sources, heights = []) {
  const [original, ...files] = sources;
  const levels = new Map([[original.height, original]]);
  for (const file of [...files, ...heights.map(height => ({height}))]) {
    if (file.height && (!original.height || file.height < original.height) && !levels.has(file.height)) {
      levels.set(file.height, file);
    }
  }
  return [...levels.values()].sort((a, b) => b.height - a.height);
}

export function preferredLevel(levels, preferred) {
  if (!Number.isInteger(preferred) || preferred <= 0) return null;
  return levels.find(level => level.height && level.height <= preferred) || levels.at(-1);
}

export function setupQuality(video, data, storage, toast) {
  const original = data.sources[0];
  const profile = data.transcode;
  const mime = profile?.audio ? 'video/mp4; codecs="avc1.4d402a,mp4a.40.2"' : 'video/mp4; codecs="avc1.4d402a"';
  const supported = profile && globalThis.MediaSource?.isTypeSupported(mime);
  const levels = qualityLevels(data.sources, supported ? profile.heights : []);
  const name = level => level.height ? level.height + 'p' +
    (data.video.fps >= 50 ? Math.round(data.video.fps) : '') : 'Original';
  const choices = levels.map(level => [level, name(level)]);
  choices.push([null, 'Auto']);
  let selected, current, stream;

  function apply(level) {
    selected = level;
    const target = level || original;
    if (target === current) return;
    current = target;
    const time = video.currentTime;
    const playing = !video.paused;
    stream?.abort();
    if (target.url) {
      video.src = target.url;
    } else {
      stream = new AbortController();
      streamSegments(video, data.video.id, target.height, profile, mime, stream.signal, () => {
        apply(null);
        toast('Lower quality unavailable. Playing the original.');
      });
    }
    if (time) video.currentTime = time;
    if (playing) video.play().catch(() => {});
  }

  apply(preferredLevel(levels, storage.get('quality', 0)));
  return {
    choices,
    get selected() { return selected; },
    get label() { return selected ? name(selected) : 'Auto (' + name(original) + ')'; },
    select(level) {
      storage.set('quality', level?.height || 0);
      apply(level);
    },
    stop() { stream?.abort(); }
  };
}

// Each segment starts with a keyframe at time zero. Place it on the original
// timeline so seeking doesn't require encoding everything before the playhead.
function streamSegments(video, id, height, {seconds, duration}, mime, signal, fallback) {
  const source = new MediaSource();
  const url = URL.createObjectURL(source);
  signal.addEventListener('abort', () => URL.revokeObjectURL(url), {once:true});
  const loaded = new Set();
  let buffer, fetching = false;

  async function fill() {
    if (signal.aborted || fetching || !buffer || buffer.updating) return;
    fetching = true;
    try {
      const first = Math.min(Math.floor(video.currentTime / seconds), Math.ceil(duration / seconds) - 1);
      // Keep nearby segments for replay. Discard distant ranges after a seek.
      for (const index of loaded) {
        if (Math.abs(index - first) > 5) {
          loaded.delete(index);
          buffer.remove(index * seconds, (index + 1) * seconds);
          return;
        }
      }
      let index = first;
      while (loaded.has(index)) index++;
      if (index * seconds >= duration) {
        if (source.readyState === 'open') source.endOfStream();
        return;
      }
      if (index > first + (video.paused ? 0 : 2)) return;
      const response = await api('/videos/' + encodeURIComponent(id) + '/segments/' + height + '/' + index, {signal});
      if (!response.ok) throw new Error();
      const bytes = await response.arrayBuffer();
      if (signal.aborted) return;
      buffer.timestampOffset = index * seconds;
      buffer.appendBuffer(bytes);
      loaded.add(index);
    } catch {
      if (!signal.aborted) fallback();
    } finally {
      fetching = false;
    }
  }

  source.addEventListener('sourceopen', () => {
    try {
      source.duration = duration;
      buffer = source.addSourceBuffer(mime);
      buffer.addEventListener('updateend', fill, {signal});
      buffer.addEventListener('error', fallback, {signal});
      for (const event of ['play', 'timeupdate', 'seeking']) video.addEventListener(event, fill, {signal});
      fill();
    } catch { fallback(); }
  }, {once:true, signal});
  video.src = url;
}
