// The "Send to AMS" bookmark. It runs on the Zameen agency page in the person's own browser: reads every listing
// (all pages), optionally each listing's full description and photos, and posts them to AMS with the sync key. If the
// browser won't let Zameen talk to AMS, it saves a file instead, to upload on AMS → Inventory → Zameen sync.
// Plain old JavaScript on purpose (it runs inside Zameen's page, not through the AMS build). Client-safe.

const READ_SRC = String.raw`async function (DEEP) {
  var blocked = /security check|verify you are human|access denied/i.test(document.title + ' ' + ((document.body || {}).innerText || '').slice(0, 400));
  if (blocked) return { blocked: true, list: [], full: false, purpose: '' };
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;top:16px;right:16px;width:340px;background:#0b1b3a;color:#fff;font:14px/1.45 system-ui,sans-serif;padding:14px 16px;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.4)';
  document.body.appendChild(box);
  function say(t) { box.innerHTML = '<b style="font-size:15px">AMS · Zameen sync</b><div style="margin-top:6px">' + t + '</div>'; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function grab(text, marker) {
    var i = text.indexOf(marker); if (i < 0) return null;
    i = text.indexOf('{', i); if (i < 0) return null;
    var depth = 0, inStr = false, esc = false;
    for (var j = i; j < text.length; j++) {
      var c = text[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) { try { return JSON.parse(text.slice(i, j + 1)); } catch (e) { return null; } } }
    }
    return null;
  }
  function findHits(o, d) {
    if (!o || typeof o !== 'object' || d > 7) return null;
    if (Array.isArray(o)) { if (o.length && o[0] && typeof o[0] === 'object' && 'externalID' in o[0] && 'price' in o[0]) return o; }
    for (var k in o) { var r = findHits(o[k], d + 1); if (r) return r; }
    return null;
  }
  function findById(o, id, d) {
    if (!o || typeof o !== 'object' || d > 8) return null;
    if (!Array.isArray(o) && String(o.externalID) === id && ('description' in o || 'photos' in o)) return o;
    for (var k in o) { var r = findById(o[k], id, d + 1); if (r) return r; }
    return null;
  }
  var photo = function (id) { return 'https://media.zameen.com/thumbnails/' + id + '-800x600.jpeg'; };
  function linksIn(html) {
    var m, re = /href="(\/Property\/[^"]*?-(\d{5,})-\d+-\d+\.html)"/g, out = {};
    while ((m = re.exec(html))) out[m[2]] = location.origin + m[1];
    return out;
  }
  function fromHit(h, links) {
    var id = String(h.externalID);
    var photos = (h.photoIDs || (h.photos || []).map(function (x) { return x.id; })).filter(Boolean).map(photo);
    if (!photos.length && h.coverPhoto && h.coverPhoto.id) photos = [photo(h.coverPhoto.id)];
    return {
      id: id, url: links[id], title: h.title, price: h.price, purpose: h.purpose,
      type: (h.category || []).map(function (c) { return c.nameSingular || c.name; }).join(' '),
      areaSqm: h.area, beds: h.rooms, baths: h.baths,
      locs: (h.location || []).map(function (l) { return l.name; }), photos: photos,
      description: h.description || undefined,
      lat: h.geography && h.geography.lat, lng: h.geography && h.geography.lng
    };
  }
  function fromCards(doc, links) {
    var out = [], seen = {};
    doc.querySelectorAll('a[href*="/Property/"]').forEach(function (a) {
      var m = (a.getAttribute('href') || '').match(/-(\d{5,})-\d+-\d+\.html/); if (!m || seen[m[1]]) return;
      var card = a.closest('li,article') || a.parentElement; if (!card) return;
      seen[m[1]] = 1;
      var t = card.textContent || '';
      var shots = (card.innerHTML.match(/https:\/\/media\.zameen\.com\/thumbnails\/\d+-\d+x\d+\.(?:jpe?g|webp)/g) || []).map(function (u) { return u.replace(/-\d+x\d+\.\w+$/, '-800x600.jpeg'); });
      var src = shots[0];
      var beds = card.querySelector('[aria-label*="Bed"]'), baths = card.querySelector('[aria-label*="Bath"]');
      out.push({
        id: m[1], url: links[m[1]] || location.origin + a.getAttribute('href'),
        title: ((card.querySelector('h2') || {}).textContent || a.getAttribute('title') || '').trim(),
        price: (t.match(/PKR\s*[\d.,]+\s*(Arab|Crore|Lakh|Thousand)?/i) || [])[0],
        sizeText: (t.match(/[\d.,]+\s*(Marla|Kanal|Sq\.?\s*Yd\.?|Sq\.?\s*Ft\.?)/i) || [])[0],
        beds: beds && beds.textContent, baths: baths && baths.textContent,
        locs: [((card.querySelector('[aria-label*="Location"]') || {}).textContent || '').trim()],
        photos: shots.filter(function (u, i) { return shots.indexOf(u) === i; }).slice(0, 30),
        purpose: /Rentals/i.test(location.pathname) ? 'for-rent' : 'for-sale'
      });
    });
    return out;
  }
  function readPage(html, doc) {
    var links = linksIn(html);
    var st = doc === document && window.state ? window.state : grab(html, 'window.state');
    var hits = findHits(st, 0);
    return hits ? hits.map(function (h) { return fromHit(h, links); }) : fromCards(doc, links);
  }
  var all = {}, order = [];
  function add(list) { var n = 0; list.forEach(function (l) { if (l.id && !all[l.id]) { all[l.id] = l; order.push(l.id); n++; } }); return n; }
  say('Reading this page…');
  add(readPage(document.documentElement.outerHTML, document));
  var pageRe = /-(\d+)\.html/, full = true;
  if (pageRe.test(location.pathname)) {
    for (var p = 2; p <= 80; p++) {
      say('Reading page ' + p + '… <b>' + order.length + '</b> listings so far');
      var url = location.pathname.replace(pageRe, '-' + p + '.html') + location.search;
      try {
        var res = await fetch(url, { credentials: 'include' }); if (!res.ok) break;
        var html = await res.text(); var doc = new DOMParser().parseFromString(html, 'text/html');
        if (!add(readPage(html, doc))) break;
      } catch (e) { full = false; break; }
      await sleep(900);
    }
  }
  var purpose = /Rentals/i.test(location.pathname) ? 'rent' : 'sale';
  var deep = DEEP === 'ask' ? order.length && confirm('Found ' + order.length + ' listings.\n\nAlso read each listing’s full description and all its photos? (slower: about ' + Math.ceil(order.length * 1.1 / 60) + ' min, keep this tab open)\n\nOK = full details and ALL photos (recommended)\nCancel = quick, cover photo only') : !!DEEP;
  if (deep) {
    for (var i = 0; i < order.length; i++) {
      var l = all[order[i]]; if (!l.url) continue;
      say('Reading details ' + (i + 1) + ' of ' + order.length + '…');
      try {
        var h2 = await (await fetch(l.url, { credentials: 'include' })).text();
        var d = findById(grab(h2, 'window.state'), l.id, 0);
        if (d) {
          if (d.description) l.description = d.description;
          if (d.photos && d.photos.length) l.photos = d.photos.map(function (x) { return photo(x.id || x.externalID); }).filter(function (u) { return !/undefined/.test(u); });
        }
      } catch (e) {}
      await sleep(700);
    }
  }
  return { list: order.map(function (id) { return all[id]; }), full: full, purpose: purpose, say: say };
}`;

const SRC = String.raw`async function (AMS, KEY) {
  if (window.__amsZameen) return; window.__amsZameen = 1;
  var READ = __READ__;
  var got = await READ('ask');
  if (got.blocked) { alert('Zameen is showing a security check. Tick it, wait for the listings to show, then click Send to AMS again.'); window.__amsZameen = 0; return; }
  var list = got.list, full = got.full, purpose = got.purpose, say = got.say, order = list.map(function (l) { return l.id; });
  var tot = { added: 0, updated: 0 };
  function saveFile() {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ purpose: purpose, full: full, listings: list })], { type: 'application/json' }));
    a.download = 'zameen-listings-' + purpose + '.json'; document.body.appendChild(a); a.click();
    say('Zameen didn’t let this page talk to AMS, so the listings were saved as a file.<br><br>Open <b>AMS → Inventory → Zameen sync</b> and upload <b>' + a.download + '</b>. <a href="' + AMS + '/inventory/zameen" target="_blank" style="color:#9fd">Open AMS</a>');
  }
  try {
    for (var k = 0; k < list.length; k += 20) {
      say('Sending to AMS… ' + Math.min(k + 20, list.length) + ' of ' + list.length);
      var r = await fetch(AMS + '/api/zameen/sync', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: KEY, listings: list.slice(k, k + 20) }) });
      var j = await r.json(); if (!r.ok) throw new Error(j.error || 'AMS said no');
      tot.added += j.added || 0; tot.updated += j.updated || 0;
    }
    var f = await (await fetch(AMS + '/api/zameen/sync', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: KEY, done: true, full: full, purpose: purpose, seen: order, totals: tot }) })).json();
    say('Done ✅<br><b>' + tot.added + '</b> new, <b>' + tot.updated + '</b> updated' + (f.gone ? ', <b>' + f.gone + '</b> no longer on Zameen' : '') + '.<br>Photos are downloading into AMS now.<br><br><a href="' + AMS + '/inventory?src=zameen" target="_blank" style="color:#9fd">Open in AMS</a>');
  } catch (e) {
    if (/key|allowed|Not allowed/i.test(String(e && e.message))) say('AMS refused the sync key: ' + e.message + '. Make a new bookmark in AMS → Inventory → Zameen sync.');
    else saveFile();
  }
  setTimeout(function () { window.__amsZameen = 0; }, 3000);
}`;

/** The bookmark link (drag to the bookmarks bar). */
export function zameenBookmarklet(amsUrl: string, key: string) {
  return `javascript:${encodeURIComponent(`(${SRC.replace("__READ__", () => READ_SRC)})(${JSON.stringify(amsUrl)},${JSON.stringify(key)})`)}`;
}

/** The reader alone (for the AMS Sync Chrome extension): `async (deep) => ({ blocked?, list, full, purpose })`. */
export const ZAMEEN_READER = READ_SRC;
