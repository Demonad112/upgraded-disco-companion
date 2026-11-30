/*
 * PoE2 Companion bookmarklet (NI1 phase 2), for phones and browsers without Tampermonkey.
 * Source: tools/userscript/bookmarklet.js. The web build turns it into a javascript: URL at /tools/bookmarklet.txt
 * (apps/web/scripts/copy-tools.mjs), which the help panel on /character shows for copying.
 *
 * Run it on a poe.ninja PoE2 character page. It reads what the page loaded (its model request, else the PoB code it
 * shows), then opens
 * <app>/character/#handoff=<base64url(deflate-raw(JSON {v:1, code, charModel, url, at}))> in this tab. The fragment
 * never reaches a server. Without CompressionStream, or when the link would be too long, it copies the PoB code and
 * opens the companion for pasting.
 *
 * Every statement ends with a semicolon and comments are block comments only: the build joins the lines.
 */
(function () {
  var APP_URL = 'https://upgraded-disco-companion.pages.dev';
  var MAX_URL = 1000000;
  var m = /^\/poe2\/profile\/([^/]+)\/([^/]+)\/character\/([^/?#]+)/.exec(location.pathname);
  if (location.hostname !== 'poe.ninja' || !m) {
    alert('PoE2 Companion: open a character on poe.ninja/poe2/profile first, then tap this bookmark.');
    return;
  }
  var dec = function (s) {
    try {
      return decodeURIComponent(s);
    } catch (e) {
      return s;
    }
  };
  var name = dec(m[3]);
  var page = location.href.split('#')[0];
  var pobOf = function (model) {
    return model && typeof model.pathOfBuildingExport === 'string' ? model.pathOfBuildingExport.trim() : '';
  };

  /* The model request the page itself made (no guessed API path), fetched again same-origin; null on any failure. */
  var readModel = function () {
    var urls = [];
    try {
      performance.getEntriesByType('resource').forEach(function (en) {
        if (/\/model\/\d+(?:[?#]|$)/.test(en.name) && dec(en.name).indexOf('/' + name + '/model/') !== -1) urls.push(en.name);
      });
    } catch (err) {}
    if (!urls.length) return Promise.resolve(null);
    var ctrl = new AbortController();
    var timer = setTimeout(function () {
      ctrl.abort();
    }, 10000);
    return fetch(urls[urls.length - 1], { credentials: 'same-origin', signal: ctrl.signal })
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (model) {
        return model && typeof model === 'object' && !Array.isArray(model) ? model : null;
      })
      .catch(function () {
        return null;
      })
      .finally(function () {
        clearTimeout(timer);
      });
  };

  /* The longest PoB code (zlib base64url, starts "eN") in an input or textarea, else in the page text. */
  var codeFromPage = function () {
    var best = '';
    var take = function (text) {
      var found = String(text || '').replace(/\s+/g, '').match(/eN[A-Za-z0-9_-]{200,}={0,2}/g);
      if (found) found.forEach(function (c) {
        if (c.length > best.length) best = c;
      });
    };
    var fields = document.querySelectorAll('input, textarea');
    for (var i = 0; i < fields.length; i++) take(fields[i].value);
    if (!best && document.body) take(document.body.innerText);
    return best;
  };

  var encode = function (payload) {
    var stream = new Blob([JSON.stringify(payload)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var bin = '';
      for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    });
  };

  var copyFallback = function (code, why) {
    var done = function () {
      alert('PoE2 Companion: ' + why + ' The PoB code is copied. Paste it into the PoB code box.');
      location.assign(APP_URL + '/character/');
    };
    var manual = function () {
      prompt('PoE2 Companion: ' + why + ' Copy this PoB code and paste it into the PoB code box.', code);
      location.assign(APP_URL + '/character/');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, manual);
    else manual();
  };

  readModel()
    .then(function (model) {
      var code = pobOf(model);
      if (!code) {
        model = null;
        code = codeFromPage();
      }
      if (!code) throw new Error('No PoB code on this page yet. Wait until the character has loaded, then tap the bookmark again.');
      if (typeof CompressionStream !== 'function') return copyFallback(code, 'This browser cannot pack the character into a link.');
      var at = Date.now();
      var payload = { v: 1, code: code, url: page, at: at };
      if (model) payload.charModel = model;
      return encode(payload).then(function (full) {
        var url = APP_URL + '/character/#handoff=' + full;
        if (url.length <= MAX_URL) return location.assign(url);
        return encode({ v: 1, code: code, url: page, at: at }).then(function (small) {
          var short = APP_URL + '/character/#handoff=' + small;
          if (short.length <= MAX_URL) return location.assign(short);
          return copyFallback(code, 'This character is too big for a link.');
        });
      });
    })
    .catch(function (err) {
      alert('PoE2 Companion: ' + (err && err.message ? err.message : String(err)));
    });
})();
