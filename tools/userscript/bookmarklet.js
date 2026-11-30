/*
 * PoE2 Companion bookmarklet (NI1 phase 2), for phones and browsers without Tampermonkey.
 * Source: tools/userscript/bookmarklet.js. The web build turns it into a javascript: URL at /tools/bookmarklet.txt
 * (apps/web/scripts/copy-tools.mjs), which the help panel on /character shows for copying.
 *
 * Run it on a poe.ninja PoE2 character page. It reads the character API same-origin, then opens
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
  var e = encodeURIComponent;
  var path = e(dec(m[1]).replace('#', '-')) + '/' + e(dec(m[2])) + '/' + e(dec(m[3]));
  var page = location.href.split('#')[0];

  var readVersion = function () {
    var ctrl = new AbortController();
    var timer = setTimeout(function () {
      ctrl.abort();
    }, 15000);
    return fetch('/poe2/api/events/character/' + path, { credentials: 'same-origin', signal: ctrl.signal })
      .then(function (res) {
        if (res.status === 404) throw new Error('poe.ninja has no record of this character. Is the profile public?');
        if (!res.ok || !res.body) throw new Error('poe.ninja returned ' + res.status + ' for the version.');
        var reader = res.body.getReader();
        var decoder = new TextDecoder();
        var buf = '';
        var pump = function () {
          return reader.read().then(function (chunk) {
            if (chunk.done) throw new Error('poe.ninja closed the version stream without a version.');
            buf += decoder.decode(chunk.value, { stream: true });
            var lines = buf.split('\n');
            lines.pop();
            var line = lines.find(function (l) {
              return l.indexOf('data:') === 0;
            });
            if (!line) return pump();
            reader.cancel().catch(function () {});
            var parsed = JSON.parse(line.slice(5).trim());
            if (typeof parsed.version !== 'number') throw new Error('poe.ninja returned no version. The profile may be private.');
            return parsed.version;
          });
        };
        return pump();
      })
      .finally(function () {
        clearTimeout(timer);
      });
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

  readVersion()
    .then(function (version) {
      return fetch('/poe2/api/profile/characters/' + path + '/model/' + version, { credentials: 'same-origin' });
    })
    .then(function (res) {
      if (!res.ok) throw new Error('poe.ninja returned ' + res.status + ' for the character.');
      return res.json();
    })
    .then(function (model) {
      var code = model && typeof model.pathOfBuildingExport === 'string' ? model.pathOfBuildingExport.trim() : '';
      if (!code) throw new Error('poe.ninja sent no PoB code for this character.');
      if (typeof CompressionStream !== 'function') return copyFallback(code, 'This browser cannot pack the character into a link.');
      var at = Date.now();
      return encode({ v: 1, code: code, charModel: model, url: page, at: at }).then(function (full) {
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
