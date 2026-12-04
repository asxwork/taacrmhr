// The "AMS Zameen Sync" Chrome extension, built on download with this AMS's address and its own sync key. It runs on
// an office computer: every day (from a set hour, or as soon as Chrome opens after that) it opens the agency's Homes
// and Rentals pages in a background tab, reads the listings with the same reader as the bookmark, and sends them to
// AMS. Another computer already synced today → it skips. Zameen shows its check → it brings the tab forward for a
// person to tick, then carries on. Server only (zip).
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ZAMEEN_READER } from "./zameen-bookmarklet";

export const DEFAULT_SALE_URL = "https://www.zameen.com/Homes/Pakistan-1521-1.html?agent_id=196347&types=all&property_status=available";
export const DEFAULT_RENT_URL = "https://www.zameen.com/Rentals/Pakistan-1521-1.html?agent_id=196347&types=all&property_status=available";

const BACKGROUND = String.raw`// AMS Zameen Sync — background worker.
const CFG = __CONFIG__;
const PAGE_READER = async function (DEEP2) {
  var READ = __READER__;
  var r = await READ(DEEP2);
  return { blocked: !!r.blocked, list: r.list || [], full: !!r.full, purpose: r.purpose || '', stats: r.stats || null };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

async function settings() {
  const s = await chrome.storage.local.get(['hour', 'deep', 'saleUrl', 'rentUrl', 'paused']);
  const out = Object.assign({}, CFG);
  for (const k in s) if (s[k] !== undefined && s[k] !== '') out[k] = s[k];
  return out;
}
async function post(body) {
  const r = await fetch(CFG.ams + '/api/zameen/sync', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(Object.assign({ key: CFG.key }, body)) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('AMS answered ' + r.status));
  return j;
}
async function setStatus(text, ok) {
  await chrome.storage.local.set({ status: { text: text, ok: ok, at: Date.now() } });
  chrome.action.setBadgeBackgroundColor({ color: ok === false ? '#dc2626' : '#059669' });
  chrome.action.setBadgeText({ text: ok === false ? '!' : '' });
}
function waitLoaded(tabId, ms) {
  return new Promise((res) => {
    const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(l); res(false); }, ms);
    function l(id, info) { if (id === tabId && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); res(true); } }
    chrome.tabs.onUpdated.addListener(l);
  });
}
async function read(tabId, deep) {
  const res = await chrome.scripting.executeScript({ target: { tabId: tabId }, world: 'MAIN', func: PAGE_READER, args: [deep] });
  return res && res[0] && res[0].result;
}

async function runOne(url, s) {
  const kind = /Rentals/i.test(url) ? 'rentals' : 'homes for sale';
  await setStatus('Syncing ' + kind + '…', null);
  // A pinned tab of its own: Chrome slows hidden tabs, so it is muted, pinned and kept loaded until the sync ends.
  const tab = await chrome.tabs.create({ url: url, active: false, pinned: true });
  chrome.tabs.update(tab.id, { autoDiscardable: false, muted: true }).catch(() => {});
  try {
    await waitLoaded(tab.id, 90000); await sleep(3000);
    const deep = s.deep === 'always' || (s.deep === 'weekly' && new Date().getDay() === 0);
    let got = await read(tab.id, deep).catch(() => null);
    if (got && got.blocked) {
      // Zameen wants a person: bring the tab forward and wait (up to 15 minutes) for someone to tick it.
      await chrome.tabs.update(tab.id, { active: true });
      chrome.windows.update(tab.windowId, { focused: true });
      chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: 'AMS Zameen sync', message: 'Zameen is asking for a quick check. Please tick it in the open tab — the sync carries on by itself.' });
      for (let i = 0; i < 60 && (!got || got.blocked); i++) { await sleep(15000); got = await read(tab.id, deep).catch(() => null); }
      if (!got || got.blocked) { await post({ failed: true, reason: 'Zameen showed its security check on an office computer and nobody ticked it (' + kind + '). It will try again later, or click Send to AMS on the Zameen page.' }); await setStatus('Zameen asked for a check that wasn’t ticked. Will try again.', false); return; }
    }
    if (!got || !got.list.length) { await post({ failed: true, reason: 'No listings were found on the Zameen ' + kind + ' page. Zameen may have changed its page — tell the AMS team.' }); await setStatus('No listings found on the ' + kind + ' page.', false); return; }
    const tot = { added: 0, updated: 0 };
    for (let k = 0; k < got.list.length; k += 20) {
      await setStatus('Sending ' + kind + ' to AMS… ' + Math.min(k + 20, got.list.length) + ' of ' + got.list.length, null);
      const j = await post({ listings: got.list.slice(k, k + 20) });
      tot.added += j.added || 0; tot.updated += j.updated || 0;
    }
    const f = await post({ done: true, full: got.full, purpose: got.purpose, seen: got.list.map((l) => l.id), totals: tot });
    const st = got.stats;
    const photoNote = st && st.deep ? ' All photos read for ' + st.read + (st.failed ? ', ' + st.failed + ' listing pages could not be opened' + (st.blocked ? ' (Zameen asked for a check)' : '') : '') + '.' : ' Cover photos only (Full details is off).';
    await setStatus('Synced ' + kind + ': ' + got.list.length + ' listings, ' + tot.added + ' new, ' + tot.updated + ' updated' + (f.gone ? ', ' + f.gone + ' gone from Zameen' : '') + '.' + photoNote, !(st && st.deep && st.failed > got.list.length / 2));
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

let running = false;
async function check(force) {
  if (running) return;
  const s = await settings();
  if (s.paused && !force) return;
  if (!force && new Date().getHours() < Number(s.hour || 9)) return;
  running = true;
  // Keeps the worker awake during a long sync.
  const keep = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  try {
    const st = await post({ status: true });
    for (const purpose of ['sale', 'rent']) {
      const url = purpose === 'sale' ? s.saleUrl : s.rentUrl;
      if (!url) continue;
      const last = purpose === 'sale' ? st.lastSale : st.lastRent;
      if (!force && last && new Date(last) >= today0()) continue; // another computer did it today
      await runOne(url, s);
    }
    const now = await chrome.storage.local.get('status');
    if (!now.status || now.status.ok !== false) await chrome.storage.local.set({ checkedAt: Date.now() });
  } catch (e) {
    await setStatus('Problem: ' + (e && e.message ? e.message : e), false);
  } finally {
    clearInterval(keep); running = false;
  }
}

chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create('ams-tick', { periodInMinutes: 30 }); check(false); });
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create('ams-tick', { periodInMinutes: 30 }); check(false); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'ams-tick') check(false); });
chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m && m.syncNow) { check(true).then(() => reply({ ok: true })); return true; } });
`;

const OPTIONS_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>AMS Zameen Sync</title>
<style>body{font:14px/1.5 system-ui,sans-serif;margin:0;padding:16px;width:360px;color:#0f172a}h1{font-size:16px;margin:0 0 4px}p{margin:4px 0}.muted{color:#64748b;font-size:12px}
label{display:block;margin-top:10px;font-size:12px;color:#334155}input,select{width:100%;box-sizing:border-box;margin-top:3px;padding:7px 8px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}
.row{display:flex;gap:8px}.row>*{flex:1}button{margin-top:12px;width:100%;padding:9px;border:0;border-radius:9px;background:#0b1b3a;color:#fff;font:600 14px system-ui;cursor:pointer}
button.alt{background:#fff;color:#0b1b3a;border:1px solid #cbd5e1}#st{margin-top:10px;padding:9px 10px;border-radius:9px;background:#f1f5f9}#st.ok{background:#ecfdf5;color:#065f46}#st.bad{background:#fef2f2;color:#991b1b}</style>
</head><body><h1>AMS · Zameen sync</h1><p class="muted">Every day from the hour below, while Chrome is open, your Zameen listings are sent to AMS by themselves. If another office computer already did it today, this one skips.</p>
<div id="st">Not synced yet.</div>
<button id="now">Sync now</button>
<div class="row"><label>Sync from<select id="hour"></select></label><label>Full details (all photos)<select id="deep"><option value="always">Every day</option><option value="weekly">Sundays only</option><option value="never">Never (cover photo only)</option></select></label></div>
<label>Zameen page — for sale<input id="saleUrl"></label><label>Zameen page — for rent<input id="rentUrl"></label>
<label style="display:flex;gap:6px;align-items:center"><input id="paused" type="checkbox" style="width:auto;margin:0"> Pause automatic sync on this computer</label>
<button id="save" class="alt">Save</button>
<p class="muted" id="ams"></p>
<script src="options.js"></script></body></html>`;

const OPTIONS_JS = String.raw`const CFG = __CONFIG__;
const $ = (id) => document.getElementById(id);
for (let h = 5; h <= 20; h++) { const o = document.createElement('option'); o.value = h; o.textContent = (h % 12 || 12) + ':00 ' + (h < 12 ? 'am' : 'pm'); $('hour').appendChild(o); }
$('ams').textContent = 'Sends to ' + CFG.ams;
async function load() {
  const s = await chrome.storage.local.get(['hour', 'deep', 'saleUrl', 'rentUrl', 'paused', 'status']);
  $('hour').value = s.hour || CFG.hour; $('deep').value = s.deep || CFG.deep; $('saleUrl').value = s.saleUrl || CFG.saleUrl; $('rentUrl').value = s.rentUrl || CFG.rentUrl; $('paused').checked = !!s.paused;
  const st = s.status;
  if (st) { $('st').textContent = st.text + ' (' + new Date(st.at).toLocaleString() + ')'; $('st').className = st.ok === true ? 'ok' : st.ok === false ? 'bad' : ''; }
}
$('save').onclick = async () => { await chrome.storage.local.set({ hour: Number($('hour').value), deep: $('deep').value, saleUrl: $('saleUrl').value.trim(), rentUrl: $('rentUrl').value.trim(), paused: $('paused').checked }); $('save').textContent = 'Saved ✓'; setTimeout(() => ($('save').textContent = 'Save'), 1500); };
$('now').onclick = () => { $('now').textContent = 'Syncing… (you can close this)'; chrome.runtime.sendMessage({ syncNow: true }, () => { $('now').textContent = 'Sync now'; load(); }); };
chrome.storage.onChanged.addListener(load);
load();
`;

const README = `AMS Zameen Sync — install (2 minutes, once per computer)

1. Unzip this file to a folder that stays on the computer (e.g. Documents\\AMS Zameen Sync). Don't delete it later.
2. In Chrome open:  chrome://extensions
3. Turn on "Developer mode" (top right).
4. Click "Load unpacked" and choose the unzipped folder.
5. Click the puzzle icon in Chrome's toolbar and pin "AMS Zameen Sync".

That's all. Every day, from the hour you choose (9 am unless changed), while Chrome is open, the listings on your
Zameen agency pages are sent to AMS by themselves. If Zameen asks for a quick check, a tab comes forward: tick it.
Click the extension's icon to see the last sync, change the hour, or press "Sync now".

Install it on 2–3 office computers so a day is never missed; only the first one each day syncs.
The extension contains a private key for your AMS: don't share the file outside the office.
`;

/** The extension as a zip, with this AMS's address and the given key built in. */
export async function buildExtensionZip(amsUrl: string, key: string) {
  const origin = new URL(amsUrl).origin;
  const cfg = JSON.stringify({ ams: origin, key, hour: 9, deep: "always", saleUrl: DEFAULT_SALE_URL, rentUrl: DEFAULT_RENT_URL });
  const manifest = {
    manifest_version: 3, name: "AMS Zameen Sync", version: "1.1.0",
    description: "Sends the agency's Zameen listings to AMS every day by itself.",
    permissions: ["alarms", "storage", "scripting", "tabs", "notifications"],
    host_permissions: ["https://www.zameen.com/*", "https://zameen.com/*", `${origin}/*`],
    background: { service_worker: "background.js" },
    action: { default_popup: "options.html", default_icon: "icon.png", default_title: "AMS Zameen Sync" },
    options_page: "options.html", icons: { "128": "icon.png" },
  };
  const zip = new JSZip();
  const dir = zip.folder("AMS Zameen Sync")!;
  dir.file("manifest.json", JSON.stringify(manifest, null, 2));
  dir.file("background.js", BACKGROUND.replace("__CONFIG__", () => cfg).replace("__READER__", () => ZAMEEN_READER));
  dir.file("options.html", OPTIONS_HTML);
  dir.file("options.js", OPTIONS_JS.replace("__CONFIG__", () => cfg));
  dir.file("README.txt", README);
  dir.file("icon.png", await readFile(path.join(process.cwd(), "public", "brand", "icon.png")).catch(() => readFile(path.join(process.cwd(), "public", "icon.png"))));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
