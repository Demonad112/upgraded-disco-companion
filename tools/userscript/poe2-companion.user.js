// ==UserScript==
// @name         PoE2 Companion: open from poe.ninja
// @namespace    https://upgraded-disco-companion.pages.dev/
// @version      1.2.0
// @updateURL    https://upgraded-disco-companion.pages.dev/tools/poe2-companion.user.js
// @downloadURL  https://upgraded-disco-companion.pages.dev/tools/poe2-companion.user.js
// @description  Adds "Open in Companion" and "Save character sheet" to poe.ninja PoE2 character pages: hands the whole character (PoB code, poe.ninja model, everything else the page loaded and shows) to the companion, or saves it as a Markdown sheet + JSON.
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
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @grant        GM_download
// @run-at       document-start
// @noframes
// ==/UserScript==

/*
 * NI1 phase 2. Source: tools/userscript/poe2-companion.user.js; the web build copies it to /tools/.
 *
 * On poe.ninja it reads only what the page itself loaded or shows; it never guesses an API path (1.0.x did and 404'd
 * when poe.ninja moved its API on 2026-11-18) and sends nothing to any server.
 *   1. poe.ninja's character model: the page's own /model/<n> request (Resource Timing), fetched again same-origin.
 *   2. Every other poe.ninja /api/ JSON the page requested (same rule), except other characters' models and streams.
 *   3. The page as rendered: its whole visible text, its sections, and each item's hover tooltip.
 *   4. The PoB code: the model's, else the page's "Import code for Path of Building" box.
 * "Open in Companion" stores {v:1, code, charModel?, extras?, url, at} in Tampermonkey's storage and opens
 * <app>/character/#handoff; extras are capped so the entry fits in localStorage. "Save character sheet" downloads a
 * Markdown sheet (gear, skills, defences, passives, breakdowns, page text) and the full JSON.
 * On the companion: the script moves that entry into localStorage['poe2-ninja-handoff'] and dispatches the
 * 'poe2-ninja-handoff' event; the page reads it once (apps/web/src/lib/ninjaHandoff.ts). GM storage carries it because
 * the companion sends Cross-Origin-Opener-Policy: same-origin, which cuts window.opener, so postMessage can't.
 *
 * Self-hosting or a preview? Change APP_URL and add its origin to the @match lines.
 */
;(function () {
  'use strict'

  var VERSION = '1.2.0'
  var APP_URL = 'https://upgraded-disco-companion.pages.dev'
  var GM_KEY = 'poe2-handoff'
  var LS_KEY = 'poe2-ninja-handoff'
  var EVENT = 'poe2-ninja-handoff'
  var BAR_ID = 'poe2-companion-bar'
  var BUTTON_ID = 'poe2-companion-open'
  var SAVE_ID = 'poe2-companion-save'
  var CHARACTER_PATH = /^\/poe2\/profile\/([^/]+)\/([^/]+)\/character\/([^/?#]+)/
  var MODEL_URL = /\/model\/\d+(?:[?#]|$)/
  var POB_CODE = /eN[A-Za-z0-9_-]{200,}={0,2}/g

  /** The whole hand-off entry must fit in the companion's localStorage (~5 MB, shared with the rest of the site). */
  var HANDOFF_BUDGET = 1500000
  var MAX_RESOURCES = 25
  var MAX_RESOURCE_BYTES = 2000000
  var MAX_PAGE_TEXT = 150000
  var MAX_SECTION_TEXT = 8000
  var MAX_SECTIONS_TEXT = 60000
  var MAX_TOOLTIPS = 40
  var TOOLTIP_WAIT_MS = 80
  var TOOLTIP_TIME_BUDGET_MS = 6000

  // Mirrors of the core maps the sheet needs (apps/web/test/handoffTools.test.ts checks they match):
  // SLOTS in packages/core/src/model/slots.ts, STAT_IDS in packages/core/src/model/breakdowns.ts.
  var SLOT_NAMES = {
    1: 'Helmet',
    2: 'Gloves',
    3: 'Body Armour',
    4: 'Amulet',
    5: 'Boots',
    6: 'Off Hand',
    7: 'Main Hand',
    8: 'Ring 1',
    9: 'Ring 2',
    11: 'Belt',
    15: 'Main Hand',
    16: 'Off Hand',
  }
  var SLOT_WEAPON_SET = { 6: 1, 7: 1, 15: 2, 16: 2 }
  var SLOT_ORDER = [7, 6, 15, 16, 1, 3, 2, 5, 4, 8, 9, 11]
  var STAT_NAMES = {
    0: 'Life',
    1: 'Mana',
    2: 'Energy Shield',
    3: 'Spirit',
    4: 'Armour',
    5: 'Evasion Rating',
    6: 'Strength',
    7: 'Dexterity',
    8: 'Intelligence',
    9: 'Movement Speed',
    10: 'Item Rarity',
    11: 'Endurance Charges',
    12: 'Frenzy Charges',
    13: 'Power Charges',
    14: 'Fire Resistance',
    15: 'Cold Resistance',
    16: 'Lightning Resistance',
    17: 'Chaos Resistance',
    18: 'Max Fire Resistance',
    19: 'Max Cold Resistance',
    20: 'Max Lightning Resistance',
    21: 'Max Chaos Resistance',
    24: 'Deflect Effect',
    25: 'Deflection Rating',
    26: 'Ward',
    85: 'Energy Shield Recharge Rate',
    87: 'Recharge Delay Reduction',
  }
  var SOURCE_KINDS = { 0: 'Base', 1: 'Passive', 2: 'Item', 5: 'Attribute', 7: 'Quest', 8: 'Derived' }
  var MOD_KINDS = { 0: 'flat', 1: 'increased' }
  /** Index order of poe.ninja's damage-split tuples (NINJA_DAMAGE_ORDER in packages/core/src/model/types.ts). */
  var NINJA_DAMAGE_ORDER = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos']
  var MOD_GROUPS = [
    ['enchantMods', 'Enchant'],
    ['implicitMods', 'Implicit'],
    ['runeMods', 'Rune / soul core'],
    ['fracturedMods', 'Fractured'],
    ['explicitMods', 'Explicit'],
    ['craftedMods', 'Crafted'],
    ['desecratedMods', 'Desecrated'],
    ['bondedMods', 'Bonded'],
    ['utilityMods', 'Utility'],
  ]
  var TOOLTIP_SELECTOR =
    '[role="tooltip"],[data-radix-popper-content-wrapper],[data-tippy-root],[class*="tooltip" i],[class*="popover" i],[class*="Tooltip"],[class*="Popover"]'

  var seen = []

  var api = {
    VERSION: VERSION,
    SLOT_NAMES: SLOT_NAMES,
    SLOT_WEAPON_SET: SLOT_WEAPON_SET,
    STAT_NAMES: STAT_NAMES,
    NINJA_DAMAGE_ORDER: NINJA_DAMAGE_ORDER,
    buildSheet: buildSheet,
    capturePage: capturePage,
    pageReport: pageReport,
    fitExtras: fitExtras,
    apiUrls: apiUrls,
    shapeOf: shapeOf,
  }
  // Tests read the pieces above without running either side; Tampermonkey and Violentmonkey always define GM_info.
  var hook = typeof GM_info === 'undefined' && typeof globalThis !== 'undefined' ? globalThis.__POE2_COMPANION_TEST__ : null
  if (hook && typeof hook === 'object') {
    for (var k in api) hook[k] = api[k]
    return
  }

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
    watchResources()
    var sync = function () {
      var match = CHARACTER_PATH.test(location.pathname)
      var bar = document.getElementById(BAR_ID)
      if (match && !bar && document.body) document.body.appendChild(makeBar())
      if (!match && bar) bar.remove()
    }
    // poe.ninja is a single-page app: the path changes without a load, so check it on a timer.
    document.addEventListener('DOMContentLoaded', sync)
    setInterval(sync, 1000)
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Save character sheet (.md + .json)', function () {
        runAction(null, saveSheet)
      })
      GM_registerMenuCommand('Copy character sheet (Markdown)', function () {
        runAction(null, function () {
          return captureAll().then(function (c) {
            copyText(buildSheet(c))
            note('Character sheet copied.')
          })
        })
      })
      GM_registerMenuCommand('Copy page report (structure only, no values)', function () {
        runAction(null, function () {
          return capturePage(document, { tooltips: true })
            .then(pageReport)
            .then(function (report) {
            copyText(JSON.stringify(report, null, 2))
            note('Page report copied. Paste it to whoever is tuning the script; it holds no character values.')
          })
        })
      })
    }
  }

  function makeBar() {
    var bar = document.createElement('div')
    bar.id = BAR_ID
    bar.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:8px'
    bar.appendChild(makeButton(BUTTON_ID, 'Open in Companion', openInCompanion))
    bar.appendChild(makeButton(SAVE_ID, 'Save character sheet', saveSheet))
    return bar
  }

  function makeButton(id, label, action) {
    var btn = document.createElement('button')
    btn.id = id
    btn.type = 'button'
    btn.textContent = label
    btn.style.cssText =
      'padding:10px 14px;font:600 14px/1.2 system-ui,sans-serif;' +
      'background:#c9a24a;color:#111;border:1px solid #111;border-radius:0;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.4)'
    btn.addEventListener('click', function () {
      runAction(btn, action)
    })
    return btn
  }

  function runAction(btn, action) {
    var label = btn ? btn.textContent : ''
    if (btn) {
      btn.disabled = true
      btn.textContent = 'Reading character…'
    }
    var done = function () {
      if (btn) {
        btn.textContent = label
        btn.disabled = false
      }
    }
    return Promise.resolve()
      .then(action)
      .catch(function (err) {
        alert('PoE2 Companion: ' + (err && err.message ? err.message : String(err)))
      })
      .then(done)
  }

  function note(msg) {
    try {
      alert('PoE2 Companion: ' + msg)
    } catch (e) {}
  }

  function openInCompanion() {
    return captureAll(true).then(function (c) {
      var entry = { v: 1, code: c.code, url: c.url, at: Date.now() }
      if (c.model) entry.charModel = c.model
      var base = JSON.stringify(entry).length
      var extras = fitExtras(extrasOf(c), HANDOFF_BUDGET - base)
      if (extras) entry.extras = extras
      GM_setValue(GM_KEY, entry)
      GM_openInTab(APP_URL + '/character/#handoff', { active: true, insert: true })
    })
  }

  function saveSheet() {
    return captureAll().then(function (c) {
      if (!c.model && !c.code && !c.page.pageText) throw new Error('Nothing to save yet. Wait until the character has loaded.')
      var stem = fileStem(c)
      download(stem + '.md', buildSheet(c), 'text/markdown')
      var full = { capturedWith: 'poe2-companion ' + VERSION, url: c.url, at: c.at, code: c.code || null, charModel: c.model || null, extras: extrasOf(c) }
      setTimeout(function () {
        download(stem + '.json', JSON.stringify(full, null, 2), 'application/json')
      }, 400)
    })
  }

  function fileStem(c) {
    var m = CHARACTER_PATH.exec(location.pathname) || []
    var name = (c.model && c.model.name) || dec(m[3] || 'character')
    var league = (c.model && c.model.league) || dec(m[2] || '')
    var d = new Date(c.at)
    var day = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    return [name, league, day]
      .filter(Boolean)
      .join('-')
      .replace(/[^\w.-]+/g, '_')
  }

  function pad(n) {
    return n < 10 ? '0' + n : String(n)
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type + ';charset=utf-8' })
    var href = URL.createObjectURL(blob)
    try {
      var a = document.createElement('a')
      a.href = href
      a.download = name
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (e) {
      if (typeof GM_download === 'function') GM_download({ url: href, name: name })
      else throw e
    }
    setTimeout(function () {
      URL.revokeObjectURL(href)
    }, 30000)
  }

  function copyText(text) {
    if (typeof GM_setClipboard === 'function') GM_setClipboard(text, 'text')
    else if (navigator.clipboard) navigator.clipboard.writeText(text)
    else throw new Error('No clipboard access here.')
  }

  // ---------------------------------------------------------------- capture

  /** Everything the page loaded and shows for the open character. */
  function captureAll(needCode) {
    var m = CHARACTER_PATH.exec(location.pathname)
    if (!m) return Promise.reject(new Error('Open a character page first.'))
    var who = { account: dec(m[1]), league: dec(m[2]), name: dec(m[3]) }
    var url = location.href.split('#')[0]
    var modelUrl = apiUrls(seenUrls(), who).model
    return (modelUrl ? fetchJson(modelUrl) : Promise.resolve(null)).then(function (res) {
      var model = res && res.json && isObject(res.json) ? unwrap(res.json) : null
      var code = pobOf(model) || codeFromPage()
      if (needCode && !code) throw new Error('No PoB code on this page yet. Wait until the character has loaded, then press the button again.')
      return Promise.all([captureResources(who), capturePage(document, { tooltips: true })]).then(function (both) {
        return { who: who, url: url, at: Date.now(), model: model, code: code, resources: both[0], page: both[1] }
      })
    })
  }

  function extrasOf(c) {
    return { capturedWith: 'poe2-companion ' + VERSION, resources: c.resources, page: c.page }
  }

  /** poe.ninja answers `{type, charModel}`; older captures were the bare model. */
  function unwrap(json) {
    return isObject(json.charModel) ? json.charModel : json
  }

  function isObject(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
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

  /** URLs the page requested: the observer's (it outlives a full timing buffer) plus whatever the buffer holds. */
  function seenUrls() {
    var all = seen.slice()
    try {
      performance.getEntriesByType('resource').forEach(function (en) {
        all.push({ name: en.name, initiatorType: en.initiatorType, transferSize: en.transferSize })
      })
    } catch (e) {}
    var out = []
    var have = {}
    all.forEach(function (en) {
      if (en && typeof en.name === 'string' && !have[en.name]) {
        have[en.name] = true
        out.push(en)
      }
    })
    return out
  }

  function watchResources() {
    try {
      performance.setResourceTimingBufferSize(3000)
    } catch (e) {}
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (en) {
          if (seen.length < 3000) seen.push({ name: en.name, initiatorType: en.initiatorType, transferSize: en.transferSize })
        })
      }).observe({ type: 'resource', buffered: true })
    } catch (e) {}
  }

  /**
   * Splits what the page requested into this character's model (the latest request for it) and the other poe.ninja
   * /api/ JSON worth reading. Other characters' models are left out (another person's data, and large); so are
   * event streams, which never finish.
   */
  function apiUrls(entries, who) {
    var model = null
    var others = []
    entries.forEach(function (en) {
      var u
      try {
        u = new URL(en.name)
      } catch (e) {
        return
      }
      if (u.hostname !== 'poe.ninja' || u.pathname.indexOf('/api/') === -1) return
      if (MODEL_URL.test(en.name)) {
        if (dec(en.name).indexOf('/' + who.name + '/model/') !== -1) model = en.name
        return
      }
      if (/\/events?\//.test(u.pathname)) return
      others.push(en.name)
    })
    return { model: model, others: others.slice(-MAX_RESOURCES) }
  }

  function captureResources(who) {
    var urls = apiUrls(seenUrls(), who).others
    return Promise.all(
      urls.map(function (u) {
        return fetchJson(u).then(function (res) {
          if (!res) return { url: u, status: 'refused' }
          if (res.json === undefined) return { url: u, status: 'not-json', bytes: res.bytes }
          if (res.bytes > MAX_RESOURCE_BYTES) return { url: u, status: 'too-large', bytes: res.bytes }
          return { url: u, status: 'ok', bytes: res.bytes, json: res.json }
        })
      }),
    )
  }

  /** {json, bytes}, json undefined when the body isn't JSON; null on a refusal, an error or a timeout. */
  function fetchJson(url) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null
    var timer = setTimeout(function () {
      if (ctrl) ctrl.abort()
    }, 10000)
    return fetch(url, { credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (!res.ok) return null
        return res.text().then(function (text) {
          var json
          try {
            json = JSON.parse(text)
          } catch (e) {}
          return { json: json, bytes: text.length }
        })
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
      if (found)
        found.forEach(function (c) {
          if (c.length > best.length) best = c
        })
    }
    var fields = document.querySelectorAll('input, textarea')
    for (var i = 0; i < fields.length; i++) take(fields[i].value)
    if (!best && document.body) take(document.body.innerText)
    return best
  }

  /**
   * The page as rendered: its visible text, one entry per heading (the heading's own block), and the hover tooltip of
   * each item icon. Every step is capped and guarded: a changed page gives less, never an error.
   */
  function capturePage(doc, opts) {
    var page = { pageText: '', sections: [], tooltips: [], stats: { headings: 0, itemIcons: 0, tooltipHits: 0, codeBox: false } }
    try {
      page.pageText = clip(textOf(doc.body), MAX_PAGE_TEXT)
    } catch (e) {}
    try {
      var heads = toArray(doc.querySelectorAll('h1,h2,h3,h4,h5,[role="heading"]'))
      page.stats.headings = heads.length
      var used = 0
      var have = {}
      heads.forEach(function (h) {
        var title = squash(textOf(h))
        if (!title || used >= MAX_SECTIONS_TEXT) return
        var block = blockOf(h)
        var text = clip(textOf(block), MAX_SECTION_TEXT)
        if (!text || have[text]) return
        have[text] = true
        used += text.length
        page.sections.push({ title: title, text: text })
      })
    } catch (e) {}
    try {
      var fields = toArray(doc.querySelectorAll('input, textarea'))
      page.stats.codeBox = fields.some(function (f) {
        return /eN[A-Za-z0-9_-]{200,}/.test(String(f.value || '').replace(/\s+/g, ''))
      })
    } catch (e) {}
    if (!opts || !opts.tooltips) return Promise.resolve(page)
    var targets = []
    try {
      targets = itemTargets(doc)
    } catch (e) {}
    page.stats.itemIcons = targets.length
    var started = Date.now()
    var wait = (opts && opts.wait) || sleep
    var chain = Promise.resolve()
    targets.slice(0, MAX_TOOLTIPS).forEach(function (t) {
      chain = chain.then(function () {
        if (Date.now() - started > TOOLTIP_TIME_BUDGET_MS) return
        return hoverRead(doc, t, wait).then(function (text) {
          if (!text) return
          page.stats.tooltipHits++
          page.tooltips.push({ label: t.label, text: clip(text, MAX_SECTION_TEXT) })
        })
      })
    })
    return chain.then(
      function () {
        return page
      },
      function () {
        return page
      },
    )
  }

  /** The heading's block: climb while the parent still holds only this one heading. */
  function blockOf(h) {
    var el = h
    for (var i = 0; i < 4 && el.parentElement; i++) {
      var p = el.parentElement
      var count = p.querySelectorAll ? p.querySelectorAll('h1,h2,h3,h4,h5,[role="heading"]').length : 2
      if (count > 1 || p.tagName === 'BODY' || p.tagName === 'MAIN') break
      el = p
    }
    return el
  }

  /** Item icons (poe's CDN art) and the element a pointer would rest on. */
  function itemTargets(doc) {
    var out = []
    var have = []
    toArray(doc.querySelectorAll('img')).forEach(function (img) {
      var src = String(img.currentSrc || img.src || img.getAttribute('src') || '')
      if (!/poecdn|\/gen\/image\//.test(src)) return
      var el = (img.closest && img.closest('a,button,[tabindex],[role="button"],li')) || img.parentElement || img
      if (have.indexOf(el) !== -1) return
      have.push(el)
      out.push({ el: el, label: squash(img.getAttribute('alt') || img.getAttribute('title') || '') })
    })
    return out
  }

  function hoverRead(doc, t, wait) {
    var before = toArray(doc.querySelectorAll(TOOLTIP_SELECTOR))
    fire(t.el, ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'focus'])
    return wait(TOOLTIP_WAIT_MS).then(function () {
      var text = ''
      try {
        var after = toArray(doc.querySelectorAll(TOOLTIP_SELECTOR))
        var fresh = after.filter(function (n) {
          return before.indexOf(n) === -1
        })
        var pick = fresh.length ? fresh : after.filter(visible)
        pick.forEach(function (n) {
          var s = textOf(n)
          if (s.length > text.length) text = s
        })
      } catch (e) {}
      fire(t.el, ['pointerout', 'pointerleave', 'mouseout', 'mouseleave', 'blur'])
      return text.trim()
    })
  }

  function fire(el, types) {
    types.forEach(function (type) {
      try {
        var Ctor = /^pointer/.test(type) && typeof PointerEvent === 'function' ? PointerEvent : /^(focus|blur)$/.test(type) ? FocusEvent : MouseEvent
        el.dispatchEvent(new Ctor(type, { bubbles: !/enter|leave|focus|blur/.test(type), cancelable: true, view: window }))
      } catch (e) {}
    })
  }

  function visible(n) {
    try {
      var r = n.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    } catch (e) {
      return false
    }
  }

  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms)
    })
  }

  function toArray(list) {
    return Array.prototype.slice.call(list || [])
  }

  /** An element's visible text; a PoB code in it is replaced by a pointer (the sheet and hand-off carry it once). */
  function textOf(el) {
    if (!el) return ''
    var t = typeof el.innerText === 'string' ? el.innerText : el.textContent
    return String(t || '')
      .replace(/eN[A-Za-z0-9_-]{200,}={0,2}/g, '[PoB code: see the code section]')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }

  function squash(s) {
    return String(s || '').replace(/\s+/g, ' ').trim()
  }

  function clip(s, max) {
    return s.length > max ? s.slice(0, max) + '\n… (cut at ' + max + ' characters)' : s
  }

  /**
   * Fits the hand-off extras into `budget` characters of JSON: drops the largest resources first, then tooltips, then
   * sections, then the page text, and lists what went. Null when nothing fits.
   */
  function fitExtras(extras, budget) {
    if (!extras || budget <= 0) return null
    var out = {
      capturedWith: extras.capturedWith,
      resources: (extras.resources || []).map(function (r) {
        return r
      }),
      page: extras.page
        ? { pageText: extras.page.pageText, sections: (extras.page.sections || []).slice(), tooltips: (extras.page.tooltips || []).slice(), stats: extras.page.stats }
        : undefined,
    }
    var dropped = []
    var size = function () {
      return JSON.stringify(out).length + JSON.stringify(dropped).length + 20
    }
    var big = out.resources
      .map(function (r, i) {
        return { i: i, bytes: r.json === undefined ? 0 : JSON.stringify(r.json).length }
      })
      .filter(function (x) {
        return x.bytes > 0
      })
      .sort(function (a, b) {
        return b.bytes - a.bytes
      })
    for (var j = 0; j < big.length && size() > budget; j++) {
      var r = out.resources[big[j].i]
      out.resources[big[j].i] = { url: r.url, status: 'dropped', bytes: r.bytes }
      dropped.push('resource ' + r.url)
    }
    if (out.page) {
      var steps = [
        ['tooltips', 'item tooltips'],
        ['sections', 'page sections'],
      ]
      steps.forEach(function (s) {
        if (size() > budget && out.page[s[0]].length) {
          out.page[s[0]] = []
          dropped.push(s[1])
        }
      })
      if (size() > budget && out.page.pageText) {
        out.page.pageText = ''
        dropped.push('page text')
      }
    }
    if (dropped.length) out.dropped = dropped
    return size() > budget ? null : out
  }

  /** A structure-only report for tuning the script: what loaded, JSON shapes, DOM counts. No character values. */
  function pageReport(page) {
    var m = CHARACTER_PATH.exec(location.pathname) || []
    var who = { account: dec(m[1] || ''), league: dec(m[2] || ''), name: dec(m[3] || '') }
    var hide = function (s) {
      var out = String(s)
      ;[who.account, who.account.split(/[-#]/)[0], who.name].forEach(function (v, i) {
        if (!v || v.length < 3) return
        var tag = i === 2 ? '<character>' : '<account>'
        out = out.split(v).join(tag).split(encodeURIComponent(v)).join(tag)
      })
      return out
    }
    var entries = seenUrls()
    var split = apiUrls(entries, who)
    var jsonUrls = split.others.concat(split.model ? [split.model] : [])
    return Promise.all(
      jsonUrls.map(function (u) {
        return fetchJson(u).then(function (res) {
          return { url: hide(u), status: !res ? 'refused' : res.json === undefined ? 'not-json' : 'ok', bytes: res ? res.bytes : 0, shape: res && res.json !== undefined ? shapeOf(res.json, 3) : null }
        })
      }),
    ).then(function (json) {
      return {
        reportOf: 'poe2-companion ' + VERSION,
        page: hide(location.pathname),
        resources: entries.map(function (en) {
          return { url: hide(en.name), initiatorType: en.initiatorType, transferSize: en.transferSize }
        }),
        json: json,
        dom: {
          headings: page.sections.map(function (s) {
            return hide(s.title)
          }),
          headingCount: page.stats.headings,
          itemIcons: page.stats.itemIcons,
          tooltipHits: page.stats.tooltipHits,
          tooltipLengths: page.tooltips.map(function (t) {
            return t.text.length
          }),
          pageTextLength: page.pageText.length,
          codeBox: page.stats.codeBox,
        },
      }
    })
  }

  /** Keys and types only, `depth` levels down; arrays give their length and the shape of the first element. */
  function shapeOf(v, depth) {
    if (Array.isArray(v)) return depth > 0 && v.length ? ['array(' + v.length + ')', shapeOf(v[0], depth - 1)] : 'array(' + v.length + ')'
    if (isObject(v)) {
      if (depth <= 0) return 'object(' + Object.keys(v).length + ' keys)'
      var o = {}
      Object.keys(v)
        .slice(0, 80)
        .forEach(function (key) {
          o[key] = shapeOf(v[key], depth - 1)
        })
      return o
    }
    return v === null ? 'null' : typeof v
  }

  // ---------------------------------------------------------------- character sheet (Markdown)

  /**
   * The whole character as one Markdown sheet. Numbers are poe.ninja's (its model), shown as read; with no model the
   * page's own text stands in. c: {model, code, url, at, page, resources}.
   */
  function buildSheet(c) {
    var m = c.model
    var L = []
    var title = m ? [m.name, m.class].filter(Boolean).join(', ') : 'Character'
    L.push('# ' + (title || 'Character'))
    L.push('')
    var facts = []
    if (m) {
      if (m.level != null) facts.push(['Level', m.level])
      if (m.class) facts.push(['Class', m.class])
      if (m.league) facts.push(['League', m.league])
      if (m.account) facts.push(['Account', m.account])
      if (m.passiveTreeName) facts.push(['Passive tree', m.passiveTreeName])
      if (m.updatedUtc) facts.push(['Updated', m.updatedUtc])
      if (m.lastSeenUtc) facts.push(['Last seen', m.lastSeenUtc])
      if (m.lastCheckedUtc) facts.push(['Last checked', m.lastCheckedUtc])
    }
    if (c.url) facts.push(['poe.ninja', c.url])
    facts.push(['Captured', new Date(c.at || Date.now()).toISOString() + ' by poe2-companion ' + VERSION])
    L.push(table(['', ''], facts))
    if (!m) {
      L.push('')
      L.push("> poe.ninja's character model wasn't available, so the sections below are the page's own text.")
    }

    if (m) {
      defences(L, m.defensiveStats)
      skills(L, m.skills)
      gear(L, m)
      itemList(L, 'Jewels', m.jewels)
      itemList(L, 'Flasks and charms', m.flasks)
      passives(L, m)
      breakdowns(L, m.breakdowns)
      other(L, m)
    }
    pageText(L, c.page)
    resourcesList(L, c.resources)
    if (c.code) {
      L.push('')
      L.push('## Path of Building code')
      L.push('')
      L.push('```text')
      L.push(c.code)
      L.push('```')
    }
    return L.join('\n') + '\n'
  }

  function defences(L, d) {
    if (!isObject(d)) return
    L.push('')
    L.push('## Defences')
    L.push('')
    var rows = []
    var add = function (label, key, fmt) {
      if (typeof d[key] === 'number') rows.push([label, fmt ? fmt(d[key]) : num(d[key])])
    }
    add('Life', 'life')
    add('Energy shield', 'energyShield')
    add('Ward', 'ward')
    add('Mana', 'mana')
    add('Spirit', 'spirit')
    add('Life regen', 'lifeRegen', function (v) {
      return num(v, 1) + ' /s'
    })
    add('Armour', 'armour')
    add('Evasion rating', 'evasionRating')
    add('Chance to evade', 'evadeChance', pct)
    add('Deflection rating', 'deflectionRating')
    add('Deflect chance', 'deflectChance', pct)
    add('Deflect effect', 'deflectEffect', pct)
    add('Block chance', 'blockChance', pct)
    add('Movement speed', 'movementSpeed', pct)
    add('Item rarity', 'itemRarity', pct)
    add('Strength', 'strength')
    add('Dexterity', 'dexterity')
    add('Intelligence', 'intelligence')
    add('Endurance charges', 'enduranceCharges')
    add('Frenzy charges', 'frenzyCharges')
    add('Power charges', 'powerCharges')
    add('Effective health pool', 'effectiveHealthPool')
    add('Lowest maximum hit taken', 'lowestMaximumHitTaken')
    if (rows.length) L.push(table(['Stat', 'Value'], rows))

    var res = []
    ;['fire', 'cold', 'lightning', 'chaos'].forEach(function (t) {
      var v = d[t + 'Resistance']
      if (typeof v !== 'number') return
      var max = d[t + 'ResistanceMax']
      var over = d[t + 'ResistanceOverCap']
      res.push([cap(t), pct(v), typeof max === 'number' ? pct(max) : '', typeof over === 'number' ? pct(over) : ''])
    })
    if (res.length) {
      L.push('')
      L.push(table(['Resistance', 'Value', 'Max', 'Over cap'], res))
    }

    var hits = []
    ;['physical', 'fire', 'cold', 'lightning', 'chaos'].forEach(function (t) {
      var hit = d[t + 'MaximumHitTaken']
      var dr = isObject(d.damageReductions) && isObject(d.damageReductions[t]) ? d.damageReductions[t] : null
      var taken = isObject(d.physicalTakenAs) ? d.physicalTakenAs[t] : undefined
      if (typeof hit !== 'number' && !dr && typeof taken !== 'number') return
      hits.push([
        cap(t),
        typeof hit === 'number' ? num(hit) : '',
        dr && typeof dr.value === 'number' ? pct(dr.value) + (typeof dr.max === 'number' ? ' (max ' + pct(dr.max) + ')' : '') : '',
        typeof taken === 'number' ? pct(taken) : '',
      ])
    })
    if (hits.length) {
      L.push('')
      L.push(table(['Damage type', 'Maximum hit taken', 'Damage reduction', 'Physical taken as'], hits))
    }
  }

  function skills(L, list) {
    if (!Array.isArray(list) || !list.length) return
    L.push('')
    L.push('## Skills')
    list.forEach(function (s, i) {
      if (!isObject(s)) return
      var gems = Array.isArray(s.allGems) ? s.allGems.filter(isObject) : []
      var actives = gems.filter(function (g) {
        return !isSupport(g)
      })
      var supports = gems.filter(isSupport)
      var dps = Array.isArray(s.dps) ? s.dps.filter(isObject) : []
      var name = (dps[0] && dps[0].name) || (actives[0] && gemName(actives[0])) || 'Skill group'
      L.push('')
      L.push('### ' + (i + 1) + '. ' + name + (s.group != null ? ' (group ' + s.group + ')' : '') + (s.weaponSet != null ? ' · weapon set ' + s.weaponSet : ''))
      if (actives.length) L.push('- Gems: ' + actives.map(gemLabel).join(' · '))
      if (supports.length) L.push('- Supports: ' + supports.map(gemLabel).join(' · '))
      dps.forEach(function (e) {
        var parts = []
        if (e.name && dps.length > 1) parts.push('**' + e.name + '**')
        if (typeof e.dps === 'number') parts.push('Hit DPS ' + num(e.dps))
        if (typeof e.dotDps === 'number' && e.dotDps) parts.push('DoT DPS ' + num(e.dotDps))
        if (typeof e.combinedDps === 'number') parts.push('Combined DPS ' + num(e.combinedDps))
        if (typeof e.rate === 'number') parts.push(num(e.rate, 2) + ' uses/s')
        if (typeof e.hitRate === 'number') parts.push(pct(e.hitRate * 100) + ' of uses hit')
        if (typeof e.critChance === 'number') parts.push('Crit ' + pct(e.critChance))
        if (typeof e.critMultiplier === 'number') parts.push('Crit multiplier ' + pct(e.critMultiplier * 100))
        if (typeof e.hitChance === 'number') parts.push('Hit chance ' + pct(e.hitChance))
        if (typeof e.projectiles === 'number') parts.push(num(e.projectiles) + ' projectiles')
        if (typeof e.forks === 'number') parts.push(num(e.forks) + ' forks')
        if (typeof e.aoeRadius === 'number') parts.push('AoE radius ' + num(e.aoeRadius, 1))
        if (parts.length) L.push('- ' + parts.join(' · '))
        var split = splitText(e.damageTypes)
        if (split) L.push('  - Hit damage: ' + split)
        var dot = splitText(e.dotDamageTypes)
        if (dot) L.push('  - DoT damage: ' + dot)
      })
    })
  }

  function isSupport(g) {
    return (isObject(g.itemData) && g.itemData.support === true) || g.support === true
  }

  function gemName(g) {
    return g.name || (isObject(g.itemData) ? g.itemData.name || g.itemData.typeLine || g.itemData.baseType : '') || 'Gem'
  }

  function gemLabel(g) {
    var level = g.level != null ? g.level : propValue(g.itemData, 'Level')
    var quality = g.quality != null ? g.quality : propValue(g.itemData, 'Quality')
    var bits = []
    if (level != null && level !== '') bits.push('level ' + level)
    if (quality != null && quality !== '' && String(quality) !== '0') bits.push('quality ' + String(quality).replace(/^\+/, '').replace(/%?$/, '%'))
    return gemName(g) + (bits.length ? ' (' + bits.join(', ') + ')' : '')
  }

  function splitText(arr) {
    if (!Array.isArray(arr)) return ''
    var parts = []
    NINJA_DAMAGE_ORDER.forEach(function (t, i) {
      if (typeof arr[i] === 'number' && arr[i] > 0) parts.push({ t: t, v: arr[i] })
    })
    parts.sort(function (a, b) {
      return b.v - a.v
    })
    return parts
      .map(function (p) {
        return p.t + ' ' + pct(p.v)
      })
      .join(' · ')
  }

  function gear(L, m) {
    var items = Array.isArray(m.items) ? m.items.filter(isObject) : []
    if (!items.length) return
    var live = m.useSecondWeaponSet === true ? 2 : 1
    L.push('')
    L.push('## Gear')
    L.push('')
    L.push('Weapon set ' + live + ' is live; the other set’s items are listed but add nothing to the build.')
    var rank = function (it) {
      var i = SLOT_ORDER.indexOf(it.itemSlot)
      return i === -1 ? 100 + Number(it.itemSlot || 0) : i
    }
    items
      .slice()
      .sort(function (a, b) {
        return rank(a) - rank(b)
      })
      .forEach(function (it) {
        var set = SLOT_WEAPON_SET[it.itemSlot]
        var label = SLOT_NAMES[it.itemSlot] || (isObject(it.itemData) && it.itemData.inventoryId) || 'Slot ' + it.itemSlot
        if (set) label += ' (weapon set ' + set + (set === live ? ', live' : ', not live') + ')'
        itemBlock(L, label, it.itemData)
      })
  }

  function itemList(L, heading, list) {
    var items = Array.isArray(list) ? list.filter(isObject) : []
    if (!items.length) return
    L.push('')
    L.push('## ' + heading)
    items.forEach(function (it, i) {
      var d = isObject(it.itemData) ? it.itemData : it
      itemBlock(L, heading === 'Jewels' ? 'Jewel ' + (i + 1) : (d.typeLine || d.baseType || 'Item ' + (i + 1)), d)
    })
  }

  function itemBlock(L, label, d) {
    L.push('')
    L.push('### ' + label)
    if (!isObject(d)) {
      L.push('- (no item data)')
      return
    }
    var name = d.name && d.name !== d.typeLine ? '**' + d.name + '** — ' + (d.typeLine || d.baseType || '') : '**' + (d.typeLine || d.baseType || d.name || 'Item') + '**'
    var tags = []
    var rarity = d.rarity || { 0: 'Normal', 1: 'Magic', 2: 'Rare', 3: 'Unique' }[d.frameType]
    if (rarity) tags.push(rarity)
    if (d.ilvl != null) tags.push('item level ' + d.ilvl)
    if (d.corrupted) tags.push('Corrupted')
    if (d.identified === false) tags.push('Unidentified')
    L.push(name + (tags.length ? ' · ' + tags.join(' · ') : ''))
    var props = propsText(d.properties)
    if (props) L.push('- Properties: ' + props)
    var req = Array.isArray(d.requirements)
      ? d.requirements
          .filter(isObject)
          .map(function (r) {
            return propText(r).replace(/^([^:{}]+): /, '$1 ')
          })
          .join(', ')
      : ''
    if (req) L.push('- Requires: ' + req)
    var sockets = Array.isArray(d.sockets) ? d.sockets : []
    var socketed = Array.isArray(d.socketedItems) ? d.socketedItems.filter(isObject) : []
    if (sockets.length || socketed.length) {
      var kinds = sockets
        .map(function (s) {
          return isObject(s) ? s.type || s.sColour || s.attr || '' : String(s)
        })
        .filter(Boolean)
      L.push(
        '- Sockets: ' +
          (sockets.length || socketed.length) +
          (kinds.length ? ' (' + kinds.join(', ') + ')' : '') +
          (socketed.length
            ? ' — ' +
              socketed
                .map(function (s) {
                  return s.name || s.typeLine || s.baseType || 'socketed'
                })
                .join('; ')
            : ''),
      )
    }
    MOD_GROUPS.forEach(function (g) {
      var mods = Array.isArray(d[g[0]]) ? d[g[0]].filter(Boolean) : []
      if (!mods.length) return
      L.push('- ' + g[1] + ':')
      mods.forEach(function (mod) {
        L.push('  - ' + String(mod).replace(/\n/g, ' / '))
      })
    })
    if (Array.isArray(d.textOnlyMods) && d.textOnlyMods.length) {
      L.push('- Text-only lines:')
      d.textOnlyMods.forEach(function (mod) {
        L.push('  - ' + mod)
      })
    }
    if (Array.isArray(d.grantedSkills) && d.grantedSkills.length) {
      L.push(
        '- Grants: ' +
          d.grantedSkills
            .map(function (s) {
              return isObject(s) ? propText(s) : String(s)
            })
            .join('; '),
      )
    }
    if (isObject(d.mods)) {
      var ids = []
      Object.keys(d.mods).forEach(function (kind) {
        var list = Array.isArray(d.mods[kind]) ? d.mods[kind] : []
        var names = list
          .map(function (x) {
            return isObject(x) ? x.id || x.name || '' : String(x)
          })
          .filter(Boolean)
        if (names.length) ids.push(kind + ': ' + names.join(', '))
      })
      if (ids.length) L.push('- Mod ids (poe.ninja): ' + ids.join(' | '))
    }
  }

  /** GGG property lists: [{name, values:[[value, type]], displayMode}]. */
  function propsText(list) {
    if (!Array.isArray(list) || !list.length) return ''
    return list
      .filter(isObject)
      .map(propText)
      .filter(Boolean)
      .join('; ')
  }

  function propText(p) {
    var name = String(p.name || '')
    var values = Array.isArray(p.values)
      ? p.values.map(function (v) {
          return Array.isArray(v) ? v[0] : v
        })
      : []
    if (/\{\d+\}/.test(name))
      return name.replace(/\{(\d+)\}/g, function (_, i) {
        return values[Number(i)] != null ? values[Number(i)] : ''
      })
    return values.length ? (name ? name + ': ' : '') + values.join(', ') : name
  }

  function propValue(d, name) {
    if (!isObject(d) || !Array.isArray(d.properties)) return null
    for (var i = 0; i < d.properties.length; i++) {
      var p = d.properties[i]
      if (isObject(p) && p.name === name && Array.isArray(p.values) && p.values.length) {
        var v = p.values[0]
        return Array.isArray(v) ? v[0] : v
      }
    }
    return null
  }

  function passives(L, m) {
    var rows = []
    var count = function (v) {
      if (Array.isArray(v)) return v.length
      if (isObject(v) && Array.isArray(v.allocated_nodes)) return v.allocated_nodes.length
      return null
    }
    if (isObject(m.passiveCounts)) {
      var pc = m.passiveCounts
      if (pc.passives != null) rows.push(['Passive points', pc.passives])
      if (pc.ascendancy != null) rows.push(['Ascendancy points', pc.ascendancy])
      if (pc.bonusPassives != null) rows.push(['Bonus passives', pc.bonusPassives])
      if (pc.anoints != null) rows.push(['Anoints', pc.anoints])
    }
    var main = count(m.passiveSelection)
    if (main != null) rows.push(['Allocated main-tree nodes', main])
    var s1 = count(m.passiveSelectionSet1)
    var s2 = count(m.passiveSelectionSet2)
    if (s1 != null) rows.push(['Weapon set 1 nodes', s1])
    if (s2 != null) rows.push(['Weapon set 2 nodes', s2])
    if (m.useSecondWeaponSet != null) rows.push(['Live weapon set', m.useSecondWeaponSet === true ? 2 : 1])
    var keys = Array.isArray(m.keystones)
      ? m.keystones
          .map(function (k) {
            return isObject(k) ? k.name || k.id || '' : String(k)
          })
          .filter(Boolean)
      : []
    if (!rows.length && !keys.length) return
    L.push('')
    L.push('## Passives')
    if (rows.length) {
      L.push('')
      L.push(table(['', ''], rows))
    }
    if (keys.length) {
      L.push('')
      L.push('Keystones: ' + keys.join(', '))
    }
  }

  function breakdowns(L, b) {
    if (!isObject(b) || !isObject(b.stats)) return
    var sources = Array.isArray(b.sources) ? b.sources : []
    var ids = Object.keys(b.stats).sort(function (x, y) {
      return Number(x) - Number(y)
    })
    if (!ids.length) return
    L.push('')
    L.push('## Stat breakdowns (poe.ninja)')
    ids.forEach(function (id) {
      var s = b.stats[id]
      if (!isObject(s)) return
      L.push('')
      var head = [STAT_NAMES[id] || 'stat_' + id]
      if (typeof s.total === 'number') head.push('total ' + num(s.total, 2))
      if (typeof s.base === 'number') head.push('base ' + num(s.base, 2))
      if (typeof s.inc === 'number') head.push('increased ' + num(s.inc, 2) + '%')
      if (typeof s.more === 'number') head.push('more ' + num(s.more, 2))
      L.push('**' + head[0] + '**' + (head.length > 1 ? ': ' + head.slice(1).join(' · ') : ''))
      var mods = Array.isArray(s.mods) ? s.mods : []
      mods.forEach(function (mod) {
        if (!Array.isArray(mod)) return
        var src = sources[mod[2]]
        var kind = Array.isArray(src) ? SOURCE_KINDS[src[0]] || 'Source ' + src[0] : 'Source'
        var from = Array.isArray(src) && src[1] ? kind + ': ' + src[1] : kind
        var how = MOD_KINDS[mod[0]] || 'type ' + mod[0]
        var val = typeof mod[1] === 'number' ? num(mod[1], 2) : String(mod[1])
        L.push('- ' + (mod[0] === 1 ? val + '% increased' : (mod[1] > 0 ? '+' : '') + val + ' ' + how) + ' — ' + from)
      })
    })
  }

  function other(L, m) {
    var rows = []
    if (m.enableBondedMods != null) rows.push(['Bonded mods enabled', String(m.enableBondedMods)])
    if (m.questStats != null) rows.push(['Quest stats', inlineJson(m.questStats)])
    if (m.status != null) rows.push(['Status', inlineJson(m.status)])
    if (!rows.length) return
    L.push('')
    L.push('## Other')
    L.push('')
    L.push(table(['', ''], rows))
  }

  function pageText(L, page) {
    if (!page) return
    if (page.tooltips && page.tooltips.length) {
      L.push('')
      L.push('## Item tooltips as poe.ninja shows them')
      page.tooltips.forEach(function (t, i) {
        L.push('')
        L.push('**' + (t.label || 'Item ' + (i + 1)) + '**')
        L.push('')
        L.push(fence(t.text))
      })
    }
    if (page.sections && page.sections.length) {
      L.push('')
      L.push('## Page sections as shown')
      page.sections.forEach(function (s) {
        L.push('')
        L.push('### ' + s.title)
        L.push('')
        L.push(fence(s.text))
      })
    } else if (page.pageText) {
      L.push('')
      L.push('## Page text as shown')
      L.push('')
      L.push(fence(page.pageText))
    }
  }

  function resourcesList(L, list) {
    if (!Array.isArray(list) || !list.length) return
    L.push('')
    L.push('## Other poe.ninja data the page loaded')
    L.push('')
    L.push(
      table(
        ['Request', 'Read', 'Size'],
        list.map(function (r) {
          var path = r.url
          try {
            var u = new URL(r.url)
            path = u.pathname + u.search
          } catch (e) {}
          return [path, r.status, r.bytes != null ? num(r.bytes) + ' chars' : '']
        }),
      ),
    )
    L.push('')
    L.push('Full contents are in the .json file under extras.resources.')
  }

  function fence(text) {
    var t = String(text || '')
    var ticks = '```'
    while (t.indexOf(ticks) !== -1) ticks += '`'
    return ticks + 'text\n' + t + '\n' + ticks
  }

  function inlineJson(v) {
    var s = JSON.stringify(v)
    return s && s.length > 400 ? s.slice(0, 400) + '…' : s
  }

  function table(head, rows) {
    var esc = function (v) {
      return String(v == null ? '' : v)
        .replace(/\|/g, '\\|')
        .replace(/\n/g, ' ')
    }
    var out = ['| ' + head.map(esc).join(' | ') + ' |', '|' + head.map(function () {
      return ' --- '
    }).join('|') + '|']
    rows.forEach(function (r) {
      out.push('| ' + r.map(esc).join(' | ') + ' |')
    })
    return out.join('\n')
  }

  function num(v, digits) {
    if (typeof v !== 'number' || !isFinite(v)) return String(v)
    return v.toLocaleString('en-US', { maximumFractionDigits: digits == null ? 0 : digits })
  }

  function pct(v) {
    return num(v, 2) + '%'
  }

  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1)
  }
})()
