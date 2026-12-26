// Counts steps of the visit without identifying anyone: no cookie, no device number, only a sum on the server.
// Each step counts once per visit, and nothing is sent when the browser asks not to be measured.
const KEY = 'vemora-visita';
const sites = [
  ['instagram', /(^|\.)(instagram\.com|ig\.me)$/],
  ['facebook', /(^|\.)(facebook\.com|fb\.me|messenger\.com)$/],
  ['google', /(^|\.)google\.(com|[a-z]{2}|com?\.[a-z]{2})$/],
  ['whatsapp', /(^|\.)(whatsapp\.com|wa\.me)$/],
];
const named = { ig: 'instagram', instagram: 'instagram', fb: 'facebook', facebook: 'facebook', google: 'google', whatsapp: 'whatsapp', wa: 'whatsapp', email: 'email', newsletter: 'email' };

export function sourceOf({ search, referrer, agent, host }) {
  const tag = new URLSearchParams(search).get('utm_source')?.trim().toLowerCase();
  if (tag) return Object.hasOwn(named, tag) ? named[tag] : 'outro';
  if (/\bInstagram\b/.test(agent)) return 'instagram';
  if (/\bFBA[NV]\b/.test(agent)) return 'facebook';
  let from;
  try {
    from = new URL(referrer).hostname;
  } catch {
    return 'direto';
  }
  if (`${host}`.split(':')[0] === from) return 'direto';
  return sites.find(([, test]) => test.test(from))?.[0] || 'outro';
}
let memory = null;
function read() {
  if (memory) return memory;
  try {
    memory = JSON.parse(sessionStorage.getItem(KEY));
  } catch {}
  return memory;
}
function write(next) {
  memory = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
}
export function startVisit() {
  if (!read()?.source)
    write({ source: sourceOf({ search: location.search, referrer: document.referrer, agent: navigator.userAgent, host: location.hostname }), done: [] });
}
export function track(step, stay) {
  if (navigator.globalPrivacyControl || navigator.webdriver) return;
  const visit = read(),
    key = step + (stay ? ':' + stay : '');
  if (!visit || visit.done.includes(key)) return;
  write({ ...visit, done: [...visit.done, key] });
  fetch('/api/visit', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-Nostay': '1' },
    body: JSON.stringify({ step, source: visit.source, ...(stay ? { stay } : {}) }),
  }).catch(() => {});
}
