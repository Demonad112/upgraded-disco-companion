// ==UserScript==
// @name         PoE2 Companion: open from poe.ninja
// @namespace    https://upgraded-disco-companion.pages.dev/
// @version      1.1.0
// @updateURL    https://upgraded-disco-companion.pages.dev/tools/poe2-companion.user.js
// @downloadURL  https://upgraded-disco-companion.pages.dev/tools/poe2-companion.user.js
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
 * On poe.ninja: the button reads what the page already loaded (its model request, else the PoB code it shows; the
 * companion can't call poe.ninja, no CORS), stores {v:1, code, charModel?, url, at} in Tampermonkey's storage and opens <app>/character/#handoff.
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
  var MODEL_URL = /\/model\/\d+(?:[?#]|$)/
  var POB_CODE = /eN[A-Za-z0-9_-]{200,}={0,2}/g
  var seenModels = []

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
    watchModels()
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
        .then(function (found) {
          var entry = { v: 1, code: found.code, url: location.href.split('#')[0], at: Date.now() }
          if (found.model) entry.charModel = found.model
          GM_setValue(GM_KEY, entry)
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

  /**
   * Reads what the page itself already loaded, so no API path is guessed (poe.ninja moved the model on 2026-11-18 and
   * the old guess 404'd): first the model request the page made (from Resource Timing, fetched again same-origin, usually
   * from cache), then the PoB code in the page's "Import code for Path of Building" box. With only the code the companion
   * imports it on poe.ninja's baseline.
   */
  function readCharacter() {
    var m = CHARACTER_PATH.exec(location.pathname)
    if (!m) return Promise.reject(new Error('Open a character page first.'))
    var name = dec(m[3])
    var urls = modelUrls().filter(function (u) {
      return dec(u).indexOf('/' + name + '/model/') !== -1
    })
    var url = urls[urls.length - 1]
    return (url ? fetchModel(url) : Promise.resolve(null)).then(function (model) {
      var fromModel = model ? pobOf(model) : ''
      if (fromModel) return { code: fromModel, model: model }
      var code = codeFromPage()
      if (code) return { code: code, model: null }
      throw new Error('No PoB code on this page yet. Wait until the character has loaded, then press the button again.')
    })
  }

  function dec(s) {
    try {
      return decodeURIComponent(s)
    } catch (e) {
      return s
    }
  }

  function pobOf(model) {
    return model && typeof model.pathOfBuildingExport === 'string' ? model.pathOfBuildingExport.trim() : ''
  }

  /** Model URLs the page requested: the observer's (it outlives a full timing buffer) plus whatever the buffer holds. */
  function modelUrls() {
    var all = seenModels.slice()
    try {
      performance.getEntriesByType('resource').forEach(function (en) {
        if (MODEL_URL.test(en.name)) all.push(en.name)
      })
    } catch (e) {}
    return all
  }

  function watchModels() {
    try {
      performance.setResourceTimingBufferSize(2000)
    } catch (e) {}
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (en) {
          if (MODEL_URL.test(en.name)) seenModels.push(en.name)
        })
      }).observe({ type: 'resource', buffered: true })
    } catch (e) {}
  }

  /** null on any failure: the page's code box is the fallback. */
  function fetchModel(url) {
    var ctrl = new AbortController()
    var timer = setTimeout(function () {
      ctrl.abort()
    }, 10000)
    return fetch(url, { credentials: 'same-origin', signal: ctrl.signal })
      .then(function (res) {
        return res.ok ? res.json() : null
      })
      .then(function (model) {
        return model && typeof model === 'object' && !Array.isArray(model) ? model : null
      })
      .catch(function () {
        return null
      })
      .finally(function () {
        clearTimeout(timer)
      })
  }

  /** The longest PoB code (zlib base64url, starts "eN") in an input or textarea, else in the page text. */
  function codeFromPage() {
    var best = ''
    var take = function (text) {
      var found = String(text || '').replace(/\s+/g, '').match(POB_CODE)
      if (found) found.forEach(function (c) {
        if (c.length > best.length) best = c
      })
    }
    var fields = document.querySelectorAll('input, textarea')
    for (var i = 0; i < fields.length; i++) take(fields[i].value)
    if (!best && document.body) take(document.body.innerText)
    return best
  }
})()
