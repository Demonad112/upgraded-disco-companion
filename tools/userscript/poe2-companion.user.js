// ==UserScript==
// @name         PoE2 Companion: open from poe.ninja
// @namespace    https://upgraded-disco-companion.pages.dev/
// @version      1.0.0
// @description  Adds "Open in Companion" to poe.ninja PoE2 character pages: hands the character (PoB code + poe.ninja model) to the companion without pasting.
// @match        https://poe.ninja/poe2/profile/*
// @match        https://upgraded-disco-companion.pages.dev/*
// @match        https://*.upgraded-disco-companion.pages.dev/*
// @match        http://localhost:3000/*
// @match        http://127.0.0.1:3000/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_openInTab
// @grant        GM_addValueChangeListener
// @run-at       document-start
// @noframes
// ==/UserScript==

/*
 * NI1 phase 2. Source: tools/userscript/poe2-companion.user.js; the web build copies it to /tools/.
 *
 * On poe.ninja: the button reads the character API same-origin (poe.ninja answers its own pages; the companion can't,
 * no CORS), stores {v:1, code, charModel, url, at} in Tampermonkey's storage and opens <app>/character/#handoff.
 * On the companion: the script moves that entry into localStorage['poe2-ninja-handoff'] and dispatches the
 * 'poe2-ninja-handoff' event; the page reads it once (apps/web/src/lib/ninjaHandoff.ts). GM storage carries it because
 * the companion sends Cross-Origin-Opener-Policy: same-origin, which cuts window.opener, so postMessage can't.
 *
 * Self-hosting or a preview? Change APP_URL and add its origin to the @match lines.
 */
;(function () {
  'use strict'

  var APP_URL = 'https://upgraded-disco-companion.pages.dev'
  var GM_KEY = 'poe2-handoff'
  var LS_KEY = 'poe2-ninja-handoff'
  var EVENT = 'poe2-ninja-handoff'
  var BUTTON_ID = 'poe2-companion-open'
  var CHARACTER_PATH = /^\/poe2\/profile\/([^/]+)\/([^/]+)\/character\/([^/?#]+)/

  if (location.hostname === 'poe.ninja') onNinja()
  else onCompanion()

  // ---------------------------------------------------------------- companion side

  function onCompanion() {
    // Only the tab this script opened (#handoff) waits for a late entry; other open tabs ignore it.
    var waiting = location.hash === '#handoff'
    function deliver(value) {
      if (!value || typeof value !== 'object') return false
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(value))
      } catch (e) {
        return false
      }
      GM_deleteValue(GM_KEY)
      waiting = false
      var fire = function () {
        window.dispatchEvent(new CustomEvent(EVENT))
      }
      fire()
      // At document-start the page has not added its listener yet; it also reads storage on load, and a second event
      // after load finds the entry already used (consumed once), so this is safe.
      if (document.readyState !== 'complete') window.addEventListener('load', fire, { once: true })
      return true
    }
    if (waiting) deliver(GM_getValue(GM_KEY, null))
    GM_addValueChangeListener(GM_KEY, function (_name, _old, value, remote) {
      if (waiting && remote && value) deliver(value)
    })
  }

  // ---------------------------------------------------------------- poe.ninja side

  function onNinja() {
    var sync = function () {
      var match = CHARACTER_PATH.test(location.pathname)
      var btn = document.getElementById(BUTTON_ID)
      if (match && !btn && document.body) document.body.appendChild(makeButton())
      if (!match && btn) btn.remove()
    }
    // poe.ninja is a single-page app: the path changes without a load, so check it on a timer.
    document.addEventListener('DOMContentLoaded', sync)
    setInterval(sync, 1000)
  }

  function makeButton() {
    var btn = document.createElement('button')
    btn.id = BUTTON_ID
    btn.type = 'button'
    btn.textContent = 'Open in Companion'
    btn.style.cssText =
      'position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 14px;font:600 14px/1.2 system-ui,sans-serif;' +
      'background:#c9a24a;color:#111;border:1px solid #111;border-radius:0;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.4)'
    btn.addEventListener('click', function () {
      var label = btn.textContent
      btn.disabled = true
      btn.textContent = 'Reading character…'
      readCharacter()
        .then(function (model) {
          var code = typeof model.pathOfBuildingExport === 'string' ? model.pathOfBuildingExport.trim() : ''
          if (!code) throw new Error('poe.ninja sent no PoB code for this character.')
          GM_setValue(GM_KEY, { v: 1, code: code, charModel: model, url: location.href.split('#')[0], at: Date.now() })
          GM_openInTab(APP_URL + '/character/#handoff', { active: true, insert: true })
          btn.textContent = label
        })
        .catch(function (err) {
          btn.textContent = label
          alert('PoE2 Companion: ' + (err && err.message ? err.message : String(err)))
        })
        .then(function () {
          btn.disabled = false
        })
    })
    return btn
  }

  /** The same two steps the proxy takes: the version from the event stream, then the model at that version. */
  function readCharacter() {
    var m = CHARACTER_PATH.exec(location.pathname)
    if (!m) return Promise.reject(new Error('Open a character page first.'))
    var dec = function (s) {
      try {
        return decodeURIComponent(s)
      } catch (e) {
        return s
      }
    }
    var e = encodeURIComponent
    var account = e(dec(m[1]).replace('#', '-'))
    var league = e(dec(m[2]))
    var name = e(dec(m[3]))
    var path = account + '/' + league + '/' + name
    return readVersion('/poe2/api/events/character/' + path).then(function (version) {
      return fetch('/poe2/api/profile/characters/' + path + '/model/' + version, { credentials: 'same-origin' }).then(function (res) {
        if (!res.ok) throw new Error('poe.ninja returned ' + res.status + ' for the character.')
        return res.json()
      })
    }).then(function (model) {
      if (!model || typeof model !== 'object' || Array.isArray(model)) throw new Error('poe.ninja sent an unexpected character.')
      return model
    })
  }

  /** The stream never closes on its own: read until the first `data:` frame, then cancel it. */
  function readVersion(url) {
    var ctrl = new AbortController()
    var timer = setTimeout(function () {
      ctrl.abort()
    }, 15000)
    return fetch(url, { credentials: 'same-origin', signal: ctrl.signal })
      .then(function (res) {
        if (res.status === 404) throw new Error('poe.ninja has no record of this character. Is the profile public?')
        if (!res.ok || !res.body) throw new Error('poe.ninja returned ' + res.status + ' for the version.')
        var reader = res.body.getReader()
        var decoder = new TextDecoder()
        var buf = ''
        var pump = function () {
          return reader.read().then(function (chunk) {
            if (chunk.done) throw new Error('poe.ninja closed the version stream without a version.')
            buf += decoder.decode(chunk.value, { stream: true })
            var lines = buf.split('\n')
            lines.pop() // the last piece may be a partial line
            var line = lines.find(function (l) {
              return l.indexOf('data:') === 0
            })
            if (!line) return pump()
            reader.cancel().catch(function () {})
            var parsed = JSON.parse(line.slice(5).trim())
            if (typeof parsed.version !== 'number') throw new Error('poe.ninja returned no version. The profile may be private.')
            return parsed.version
          })
        }
        return pump()
      })
      .finally(function () {
        clearTimeout(timer)
      })
  }
})()
