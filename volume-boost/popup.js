const api = globalThis.browser ?? globalThis.chrome;
const slider = document.getElementById('gain');
const label = document.getElementById('value');

// Runs in the page's isolated world, which persists between injections, so
// the audio graph is built once per page and only the gain changes later.
function setGain(gain) {
  const state = (globalThis.__volumeBoost ??= { context: null, nodes: new WeakMap(), gain: 1 });
  if (gain === undefined) return state.gain;
  state.gain = gain;
  if (gain === 1 && !state.context) return gain;
  state.context ??= new AudioContext();
  state.context.resume();
  for (const media of document.querySelectorAll('video, audio')) {
    if (!state.nodes.has(media)) {
      const source = state.context.createMediaElementSource(media);
      const node = state.context.createGain();
      source.connect(node).connect(state.context.destination);
      state.nodes.set(media, node);
    }
    state.nodes.get(media).gain.value = gain;
  }
  return gain;
}

async function tabId() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab.id;
}

async function apply(percent) {
  label.textContent = `${percent}%`;
  slider.value = percent;
  try {
    await api.scripting.executeScript({ target: { tabId: await tabId() }, func: setGain, args: [percent / 100] });
  } catch (err) {
    document.getElementById('status').textContent = `Cannot boost this tab: ${err.message}`;
  }
}

async function init() {
  try {
    const [result] = await api.scripting.executeScript({ target: { tabId: await tabId() }, func: setGain, args: [] });
    const percent = Math.round((result?.result ?? 1) * 100);
    label.textContent = `${percent}%`;
    slider.value = percent;
  } catch (err) {
    document.getElementById('status').textContent = `Cannot boost this tab: ${err.message}`;
  }
  slider.addEventListener('input', () => apply(Number(slider.value)));
  for (const button of document.querySelectorAll('[data-gain]')) {
    button.addEventListener('click', () => apply(Number(button.dataset.gain)));
  }
}

init();
