// Anonymous play stats, sent to Umami Cloud (cookieless, no personal data). See DESIGN.md, "Telemetry".
// Off until WEBSITE_ID is set, and always off where the game is tested: on this machine, on the tailnet, and with
// any test option in the address. Anywhere else (leo.toivio.se today, any future host) it's on.
// If the script is blocked or Umami is down, track() quietly does nothing. report() is the crash log (see the end).

const WEBSITE_ID = '572c1187-aa7f-4f59-ad22-d1a6dd246c50'; // the website id from cloud.umami.is (not a secret: it's in every page that uses it)
const SCRIPT = 'https://cloud.umami.is/script.js';

const params = new URLSearchParams(location.search), host = location.hostname;
const testing = ['bot', 'snap', 'debug', 'align', 'only', 'notut', 'read', 'stay', 'slide', 'clean', 'lose', 'gfx', 'settings'].some(k => params.has(k));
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

// Which in-app browser the game was opened in, if any (Umami's own browser stats lump these in with Safari/Chrome).
const ua = navigator.userAgent;
export const app = /FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua) ? 'facebook/messenger' : /Instagram/i.test(ua) ? 'instagram'
  : /Snapchat/i.test(ua) ? 'snapchat' : /Line\//.test(ua) ? 'line' : /\bwv\b|WebView/i.test(ua) ? 'webview' : 'browser';

// Crash log: uncaught errors and failed promises, at most 5 a visit so one broken frame can't flood the stats.
let reported = 0;
export function report(name, data) { if (reported++ < 5) track(name, { ...data, app }) }
const where = (file, line, col) => `${(file || '?').split('/').pop().split('?')[0]}:${line || 0}:${col || 0}`;
const firstLines = stack => String(stack || '').split('\n').slice(0, 4).map(s => s.replace(/https?:\/\/[^\s)]*\//g, '').replace(/\?v=\w+/g, '')).join(' | ').slice(0, 400);
if (enabled) {
  addEventListener('error', e => e.message?.includes('no WebGL') ? 0 : report('error', { message: String(e.message).slice(0, 200), at: where(e.filename, e.lineno, e.colno), stack: firstLines(e.error?.stack) }));
  addEventListener('unhandledrejection', e => report('error', { message: String(e.reason?.message || e.reason).slice(0, 200), at: 'promise', stack: firstLines(e.reason?.stack) }));
}
