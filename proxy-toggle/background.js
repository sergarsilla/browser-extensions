// Event-driven only: wakes on browser start (badge is not persisted) and on the
// keyboard shortcut, then unloads. Nothing listens to requests.
import { api, sync, toggle } from './proxy.js';

api.runtime.onStartup.addListener(sync);
api.runtime.onInstalled.addListener(sync);

api.commands.onCommand.addListener((command) => {
  if (command === 'toggle-proxy') toggle();
});
