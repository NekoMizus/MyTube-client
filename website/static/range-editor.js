import { el, button, clock } from './ui.js';
import { parseTime, validRange } from './segments.js';

export function timestamp(time) {
  const ms = Math.floor(time * 1000 + 1e-6);
  return clock(ms / 1000) + (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '');
}

export function rangeEditor(video, initial, onPick) {
  const fields = el('div','range-editor');
  const error = el('p');
  error.setAttribute('role','alert');

  const hint = el('p');
  hint.setAttribute('role','status');
  let picking;
  function resetPicker() {
    if (!picking) return;
    picking.button.textContent = picking.button.ariaLabel = picking.label;
    picking.button.classList.remove('blue');
    picking = undefined;
    hint.textContent = '';
  }

  function field(label, time) {
    const input = el('input');
    input.type = 'text';
    input.value = timestamp(time);
    input.maxLength = 16;
    input.required = true;
    input.onfocus = () => input.select();
    const point = label.toLowerCase();
    const pick = 'Pick ' + point;
    const here = button(onPick ? pick : 'Set ' + point + ' to current time', () => {
      const confirm = picking?.button === here;
      resetPicker();
      if (onPick && !confirm) {
        onPick();
        error.textContent = '';
        picking = {button:here, label:pick};
        here.textContent = here.ariaLabel = 'Set ' + point;
        here.classList.add('blue');
        hint.textContent = 'Move the video to the ' + point + ', then click Set ' + point + '.';
        return;
      }
      input.value = timestamp(video.currentTime);
      error.textContent = '';
    }, 'pill', onPick ? pick : 'Use current');
    input.oninput = resetPicker;
    here.type = 'button';
    fields.append(el('div','',el('label','',label,input),here));
    return input;
  }

  const start = field('Start', initial.start);
  const end = field('End', initial.end);
  if (onPick) fields.append(hint);
  fields.append(error);
  function read() {
    if (picking) return;
    const a = parseTime(start.value), b = parseTime(end.value);
    if (!validRange(a, b, video.duration)) {
      error.textContent = 'Enter times within the video, at least 0.1 seconds apart. Try 0:15 to 0:20.';
      return;
    }
    error.textContent = '';
    return {start:a, end:b};
  }
  return {fields, read};
}
