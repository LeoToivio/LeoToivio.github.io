// Anonymous play stats, sent to Umami Cloud (cookieless, no personal data). See DESIGN.md, "Telemetry".
// Off until WEBSITE_ID is set, and always off where the game is tested: on this machine, on the tailnet, and with
// any test option in the address. Anywhere else (leo.toivio.se today, any future host) it's on.
// If the script is blocked or Umami is down, track() quietly does nothing.

const WEBSITE_ID = '572c1187-aa7f-4f59-ad22-d1a6dd246c50'; // the website id from cloud.umami.is (not a secret: it's in every page that uses it)
const SCRIPT = 'https://cloud.umami.is/script.js';

const params = new URLSearchParams(location.search), host = location.hostname;
const testing = ['bot', 'snap', 'debug', 'align', 'only', 'notut', 'read', 'stay', 'slide', 'clean'].some(k => params.has(k));
const local = location.protocol === 'file:' || host === 'localhost' || host === '127.0.0.1' || host.endsWith('.ts.net');
export const enabled = !!WEBSITE_ID && !testing && !local;

const queue = []; // events from before the script has loaded
const send = (name, data) => { try { window.umami.track(name, data) } catch { } };
if (enabled) {
  const s = Object.assign(document.createElement('script'), { src: SCRIPT, defer: true });
  s.dataset.websiteId = WEBSITE_ID;
  s.addEventListener('load', () => { for (const [n, d] of queue.splice(0)) send(n, d) });
  document.head.append(s);
}

export function track(name, data) {
  if (!enabled) return;
  if (window.umami?.track) send(name, data);
  else if (queue.length < 50) queue.push([name, data]);
}
