/*
 * The home page (M51): café details from config.js, the pause button of
 * the scroll scenes (js/scrolly.js), prices from data/menu.json, the menu
 * teaser, the phone menu and the sticky button.
 */
(function () {
  'use strict';

  var K = window.Khotar;
  var cfg = K.cfg;
  var el = K.el;

  K.applyConfig();
  document.querySelectorAll('[data-year]').forEach(function (node) {
    node.textContent = String(new Date().getFullYear());
  });

  /* ---- Header menu (phones) ---- */
  var header = document.querySelector('.site-header');
  var toggle = document.querySelector('.nav-toggle');
  if (header && toggle) {
    var setOpen = function (open) {
      header.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'إغلاق قائمة التنقل' : 'فتح قائمة التنقل');
    };
    toggle.addEventListener('click', function () {
      setOpen(!header.classList.contains('nav-open'));
    });
    header.querySelectorAll('.site-nav a').forEach(function (link) {
      link.addEventListener('click', function () { setOpen(false); });
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') setOpen(false);
    });
  }

  /* ---- Pause / play for the scroll scenes (WCAG 2.2.2) ---- */
  // Only when the scenes can draw frames — the same check as js/scrolly.js
  // (no Data Saver / 2G, a browser that decodes them); else they keep their
  // posters anyway. The CSS shows it only while the scenes are pinned, so
  // it follows reduced motion and the screen height live. Paused = the
  // posters and no more frame downloads, remembered per phone.
  var motionToggle = document.querySelector('[data-motion-toggle]');
  if (motionToggle && !K.saveData() && typeof window.createImageBitmap === 'function' &&
      typeof window.fetch === 'function' && typeof window.Blob === 'function') {
    var paused = K.motionPaused();
    var syncToggle = function () {
      motionToggle.setAttribute('aria-pressed', paused ? 'true' : 'false');
      motionToggle.title = paused ? 'تشغيل الحركة' : 'إيقاف الحركة';
    };
    document.addEventListener('khotar:motion', function (event) {
      paused = event.detail.paused;
      syncToggle();
    });
    syncToggle();
    motionToggle.hidden = false;
    motionToggle.addEventListener('click', function () {
      K.setMotionPaused(!paused);
    });
  }

  /* ---- Sticky "شوف المنيو" on phones, after the hero ---- */
  // Hidden over the hero, over the scroll scenes (their own text and
  // buttons sit at the bottom of the screen) and over the footer.
  var sticky = document.querySelector('[data-sticky-cta]');
  var covering = Array.prototype.slice.call(document.querySelectorAll('.hero, [data-scrolly], .site-footer'));
  if (sticky && covering.length && 'IntersectionObserver' in window) {
    var seen = covering.slice(0, 1); // the hero, until the first report
    var coverObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var i = seen.indexOf(entry.target);
        if (entry.isIntersecting && i === -1) seen.push(entry.target);
        if (!entry.isIntersecting && i !== -1) seen.splice(i, 1);
      });
      sticky.hidden = seen.length > 0;
    });
    covering.forEach(function (node) { coverObserver.observe(node); });
  }

  /* ---- Features («الأجواء») from config — none until the owner confirms ---- */
  var featureList = document.querySelector('[data-features]');
  if (featureList && Array.isArray(cfg.features)) {
    cfg.features.forEach(function (f) {
      if (!f || !f.title) return;
      var li = el('li', 'feature');
      if (f.tone) li.setAttribute('data-tone', f.tone);
      li.appendChild(el('span', 'feature-dot'));
      li.appendChild(el('h3', null, f.title));
      if (f.text) li.appendChild(el('p', null, f.text));
      featureList.appendChild(li);
    });
    featureList.hidden = featureList.children.length === 0;
  }

  /* ---- Prices and the teaser from the menu ---- */
  function render(doc) {
    var byName = {};
    doc.items.forEach(function (item) { byName[K.searchKey(item.name_ar)] = item; });
    var variantMin = {};
    (doc.variants || []).forEach(function (v) {
      if (variantMin[v.item_id] === undefined || v.price < variantMin[v.item_id]) {
        variantMin[v.item_id] = v.price;
      }
    });
    function priceOf(item) {
      return variantMin[item.id] !== undefined ? variantMin[item.id] : item.price;
    }

    document.querySelectorAll('[data-featured] li[data-item]').forEach(function (li) {
      var item = byName[K.searchKey(li.getAttribute('data-item'))];
      if (!item) {
        li.hidden = true;
        return;
      }
      li.querySelector('.si-price').textContent = K.formatIqd(priceOf(item));
      if (item.sold_out) {
        li.classList.add('is-soldout');
        li.querySelector('.si-desc').textContent = 'نفد اليوم';
      }
    });

    // «شوف المنيو» of a scene opens the menu section of its items.
    document.querySelectorAll('[data-scrolly]').forEach(function (section) {
      var link = section.querySelector('[data-cat-link]');
      if (!link) return;
      var names = Array.prototype.map.call(section.querySelectorAll('[data-item]'), function (li) {
        return li.getAttribute('data-item');
      });
      var anchor = K.categoryAnchor(doc, names);
      link.setAttribute('href', anchor ? 'menu.html#' + anchor : 'menu.html');
    });

    var grid = document.querySelector('[data-teaser]');
    if (!grid) return;
    var cards = [];
    (doc.categories || []).forEach(function (category) {
      var items = doc.items.filter(function (i) {
        return i.category_id === category.id && !i.is_hookah;
      });
      if (!items.length) return;
      var withPhoto = items.filter(function (i) { return i.photo && !i.sold_out; });
      var picks = withPhoto.concat(items.filter(function (i) {
        return withPhoto.indexOf(i) === -1;
      })).slice(0, 3);
      cards.push(teaserCard(category, picks, priceOf));
    });
    if (!cards.length) return;
    grid.textContent = '';
    cards.slice(0, 3).forEach(function (card) { grid.appendChild(card); });
  }

  function teaserCard(category, items, priceOf) {
    var card = el('article', 'teaser-card');
    var cover = category.photo || (items[0] && items[0].photo);
    if (cover) {
      var img = el('img', 'teaser-cover');
      img.src = K.photoUrl(cover, 480);
      img.srcset = K.photoUrl(cover, 480) + ' 480w, ' + K.photoUrl(cover, 1200) + ' 1200w';
      img.sizes = '(min-width: 900px) 340px, calc(100vw - 32px)';
      img.width = 480;
      img.height = 240;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      card.appendChild(img);
    }
    var body = el('div', 'teaser-body');
    body.appendChild(el('h3', null, category.name_ar));
    var list = el('ul', 'teaser-items');
    items.forEach(function (item) {
      var li = el('li');
      if (item.photo) {
        var thumb = el('img', 'thumb');
        thumb.src = K.photoUrl(item.photo, 480);
        thumb.width = 72;
        thumb.height = 72;
        thumb.loading = 'lazy';
        thumb.decoding = 'async';
        thumb.alt = '';
        li.appendChild(thumb);
      } else {
        li.appendChild(el('span', 'thumb thumb-tile', item.name_ar.charAt(0)));
      }
      var text = el('div');
      text.appendChild(el('span', 'ti-name', item.name_ar));
      if (item.desc_ar) text.appendChild(el('span', 'ti-desc', item.desc_ar));
      li.appendChild(text);
      li.appendChild(el('span', 'price', K.formatIqd(priceOf(item))));
      list.appendChild(li);
    });
    body.appendChild(list);
    card.appendChild(body);
    return card;
  }

  K.loadMenu().then(render, function () {
    // No menu file (or no connection): hide the empty prices, keep the text.
    document.querySelectorAll('.si-price').forEach(function (node) { node.hidden = true; });
  });
})();
