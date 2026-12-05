/*
 * Shared helpers for the website and the QR menu (M51). No framework.
 * Everything user-visible from data is set with textContent (never HTML).
 */
(function () {
  'use strict';

  var cfg = window.KHOTAR_CONFIG || {};
  var DAY_MS = 24 * 60 * 60 * 1000;
  var BAGHDAD_OFFSET_MS = 3 * 60 * 60 * 1000; // UTC+3, no daylight saving
  var MOTION_KEY = 'khotar.motion';

  /** 12500 → "12,500" (Western digits, like the app and the design). */
  function groupDigits(n) {
    var sign = n < 0 ? '-' : '';
    return sign + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /** 12500 → "12,500 د.ع" (int IQD only). */
  function formatIqd(n) {
    return groupDigits(n) + ' د.ع';
  }

  /** Arabic search key: no diacritics / tatweel, unified alef, ya, ta marbuta. */
  function searchKey(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/گ/g, 'ك')
      .replace(/چ/g, 'ج')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /** "16:00" → minutes after midnight, or null. */
  function parseClock(value) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
    if (!m) return null;
    var h = Number(m[1]);
    var min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  /**
   * Open now? From cfg.hours.open / close (Baghdad time). A close time
   * earlier than the open time means after midnight. null = unknown.
   */
  function isOpenNow(nowMs) {
    var hours = cfg.hours || {};
    var open = parseClock(hours.open);
    var close = parseClock(hours.close);
    if (open === null || close === null || open === close) return null;
    var d = new Date((nowMs === undefined ? Date.now() : nowMs) + BAGHDAD_OFFSET_MS);
    var minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (open < close) return minutes >= open && minutes < close;
    return minutes >= open || minutes < close;
  }

  /**
   * Fills [data-cfg="key"] with config text, [data-cfg-href="tel|whatsapp|
   * instagram|map"] links, and hides [data-cfg-if="key"] when the value is
   * empty.
   */
  function applyConfig(root) {
    root = root || document;
    root.querySelectorAll('[data-cfg]').forEach(function (node) {
      var key = node.getAttribute('data-cfg');
      var value = key === 'hoursText' ? (cfg.hours && cfg.hours.text) : cfg[key];
      if (key === 'instagram' && value) value = '@' + value;
      if (value) node.textContent = (node.getAttribute('data-cfg-prefix') || '') + value;
    });
    root.querySelectorAll('[data-cfg-if]').forEach(function (node) {
      var key = node.getAttribute('data-cfg-if');
      if (!cfg[key]) node.hidden = true;
    });
    root.querySelectorAll('[data-cfg-href]').forEach(function (node) {
      var kind = node.getAttribute('data-cfg-href');
      var href = '';
      if (kind === 'tel' && cfg.phoneTel) href = 'tel:' + cfg.phoneTel;
      if (kind === 'whatsapp') href = cfg.whatsapp || '';
      if (kind === 'instagram' && cfg.instagram) {
        href = 'https://www.instagram.com/' + encodeURIComponent(cfg.instagram) + '/';
      }
      if (kind === 'map') href = cfg.mapUrl || '';
      if (href) node.setAttribute('href', href);
      else node.hidden = true;
    });
  }

  /** «جديد»: added in the last 30 days, except the menu's first 14 days. */
  var NEW_DAYS = 30;
  var NEW_GRACE_DAYS = 14;
  function isNew(createdAt, menuSince, nowMs) {
    if (typeof createdAt !== 'number') return false;
    var now = nowMs === undefined ? Date.now() : nowMs;
    if (now - createdAt > NEW_DAYS * DAY_MS || createdAt > now + DAY_MS) return false;
    if (typeof menuSince === 'number' && createdAt < menuSince + NEW_GRACE_DAYS * DAY_MS) {
      return false;
    }
    return true;
  }

  /**
   * GET data/menu.json → Promise of the parsed document (15 s limit).
   * cache: 'no-cache' = always ask the server whether the file changed (a
   * cheap 304 when not), so a phone never keeps showing yesterday's prices
   * or an item that ran out.
   */
  function loadMenu() {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 15000) : null;
    var init = { cache: 'no-cache' };
    if (controller) init.signal = controller.signal;
    return fetch('data/menu.json', init)
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(function (doc) {
        if (timer) clearTimeout(timer);
        if (!doc || doc.v !== 1 || !Array.isArray(doc.items)) throw new Error('bad menu');
        return doc;
      }, function (error) {
        if (timer) clearTimeout(timer);
        throw error;
      });
  }

  function photoUrl(slug, width) {
    return 'assets/img/' + slug + '-' + width + '.webp';
  }

  /**
   * The menu page's section anchors, by category id: the English name as a
   * slug ("Hot drinks" → "hot-drinks"), "c<n>" without one, "-2", "-3" for
   * repeats. menu.js names its sections "cat-<slug>" with it, and the home
   * page's buttons link to the same anchors (categoryAnchor).
   */
  function categorySlugs(doc) {
    var used = {};
    var slugs = {};
    ((doc && doc.categories) || []).forEach(function (category, index) {
      var base = String(category.name_en || '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      if (!base) base = 'c' + (index + 1);
      var slug = base;
      for (var n = 2; used[slug]; n++) slug = base + '-' + n;
      used[slug] = true;
      slugs[category.id] = slug;
    });
    return slugs;
  }

  /**
   * "cat-<slug>" of the section holding the first of [names] (Arabic item
   * names) found in the menu, or null — so a link follows the item, not a
   * category name that may differ on the real Hub.
   */
  function categoryAnchor(doc, names) {
    var slugs = categorySlugs(doc);
    var byName = {};
    ((doc && doc.items) || []).forEach(function (item) {
      var key = searchKey(item.name_ar);
      if (!byName[key]) byName[key] = item;
    });
    for (var i = 0; i < names.length; i++) {
      var item = byName[searchKey(names[i])];
      if (item && slugs[item.category_id]) return 'cat-' + slugs[item.category_id];
    }
    return null;
  }

  window.Khotar = {
    cfg: cfg,
    formatIqd: formatIqd,
    groupDigits: groupDigits,
    searchKey: searchKey,
    el: el,
    isOpenNow: isOpenNow,
    applyConfig: applyConfig,
    isNew: isNew,
    loadMenu: loadMenu,
    photoUrl: photoUrl,
    categorySlugs: categorySlugs,
    categoryAnchor: categoryAnchor,
    reducedMotion: function () {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    },
    /** Data Saver is on, or the connection is 2G: no scene frames. */
    saveData: function () {
      var c = window.navigator && window.navigator.connection;
      return !!(c && (c.saveData || /(^|-)2g$/.test(String(c.effectiveType || ''))));
    },
    motionPaused: readMotionPaused,
    setMotionPaused: setMotionPaused,
  };

  /*
   * The pause button of the home page (WCAG 2.2.2), remembered per phone.
   * setMotionPaused() tells the scroll scenes and the button through a
   * "khotar:motion" event on document ({ detail: { paused } }).
   */
  function readMotionPaused() {
    try {
      return window.localStorage.getItem(MOTION_KEY) === 'paused';
    } catch (e) {
      return false; // storage blocked (private mode): motion on
    }
  }

  function setMotionPaused(paused) {
    try {
      if (paused) window.localStorage.setItem(MOTION_KEY, 'paused');
      else window.localStorage.removeItem(MOTION_KEY);
    } catch (e) { /* storage blocked: only this visit */ }
    var event;
    try {
      event = new CustomEvent('khotar:motion', { detail: { paused: !!paused } });
    } catch (e) {
      event = document.createEvent('CustomEvent');
      event.initCustomEvent('khotar:motion', false, false, { paused: !!paused });
    }
    document.dispatchEvent(event);
  }

  /*
   * sw.js keeps the scenes' frame packs, the photos and the font on the
   * device between visits (hosts let the browser forget them within
   * minutes, and the packs are 1.3–3.5 MB each). After load, so the first
   * pack is not slowed down; not with Data Saver / 2G.
   */
  var nav = window.navigator;
  if (nav && 'serviceWorker' in nav && window.addEventListener && !window.Khotar.saveData()) {
    window.addEventListener('load', function () {
      nav.serviceWorker.register('sw.js').catch(function (error) {
        if (window.console) window.console.warn('sw: ' + error);
      });
    });
  }
})();
