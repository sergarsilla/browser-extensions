// The popup is the only entry point: opening it grants activeTab, injects the
// viewer once and closes. No background script, no content script on load.
const api = globalThis.browser ?? globalThis.chrome;

const MESSAGES = {
  'no-json': 'No raw JSON found on this page. (Firefox already formats application/json responses natively.)',
  'invalid-json': 'The page text is not valid JSON.',
};

function showStatus(text) {
  document.getElementById('status').textContent = text;
}

async function formatActiveTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const target = { tabId: tab.id };
  try {
    const [injection] = await api.scripting.executeScript({ target, files: ['viewer.js'] });
    const result = injection?.result;
    if (result === 'rendered') {
      await api.scripting.insertCSS({ target, files: ['viewer.css'] });
    }
    if (result === 'rendered' || result === 'toggled') {
      window.close();
      return;
    }
    showStatus(MESSAGES[result] ?? `Unexpected result: ${result}`);
  } catch (err) {
    showStatus(`Cannot run on this page: ${err.message}`);
  }
}

formatActiveTab();
