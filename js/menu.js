/*
 * The QR menu (M51): reads data/menu.json and shows the categories, items,
 * an item sheet (sizes, options, quantity, price) and the hookah flavors
 * with tag filters and house mixes. Display only — nothing is ordered here.
 * Plain ES5-style code so old phone browsers run it too.
 */
(function () {
  'use strict';

  var K = window.Khotar;
  var el = K.el;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var TAG_LABELS = { fruit: 'فواكه', mint: 'نعناع', sweet: 'حلو', ice: 'ثلج' };
  var TAG_FILTER_SUFFIX = { fruit: 'بالفواكه', mint: 'بالنعناع', sweet: 'حلوة', ice: 'بالثلج' };
  var KNOWN_TAGS = ['fruit', 'mint', 'sweet', 'ice'];

  var $ = function (selector) { return document.querySelector(selector); };
  var nodes = {
    status: $('[data-status]'),
    retry: $('[data-retry]'),
    tabsBar: $('[data-tabs-bar]'),
    tabs: $('[data-tabs]'),
    list: $('[data-view="list"]'),
    flavorsView: $('[data-view="flavors"]'),
    sections: $('[data-sections]'),
    empty: $('[data-empty]'),
    flavorHint: $('[data-flavor-hint]'),
    search: $('[data-search]'),
    tags: $('[data-tags]'),
    flavors: $('[data-flavors]'),
    flavorCount: $('[data-flavor-count]'),
    flavorEmpty: $('[data-flavor-empty]'),
    mixesSection: $('[data-mixes-section]'),
    mixesNote: $('[data-mixes-note]'),
    mixesTitle: $('[data-mixes-title]'),
    mixes: $('[data-mixes]'),
    hookahOptions: $('[data-hookah-options]'),
    hookahOptionList: $('[data-hookah-option-list]'),
    hookahPrices: $('[data-hookah-prices]'),
    headChange: $('[data-head-change]'),
    updated: $('[data-updated]'),
    back: $('[data-back]'),
    backdrop: $('[data-backdrop]'),
    sheet: $('[data-sheet]'),
  };

  var model = null;
  var state = { query: '', tag: null, view: 'list', listScroll: 0, enteredFlavors: false };

  K.applyConfig();
  showTableAndHours();

  /* ---------- Header: table number and open now ---------- */

  function showTableAndHours() {
    var badge = $('[data-table]');
    var table = null;
    try {
      table = new URLSearchParams(window.location.search).get('t');
    } catch (e) {
      table = null;
    }
    if (table) {
      table = table.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16);
    }
    if (table) {
      badge.textContent = 'طاولة ' + table;
      badge.hidden = false;
      document.title = 'طاولة ' + table + ' — ' + document.title;
    }
    var open = K.isOpenNow();
    var pill = $('[data-open]');
    if (open !== null) {
      $('[data-open-text]').textContent = open ? 'مفتوح الآن' : 'مغلق الآن';
      pill.classList.toggle('is-closed', !open);
      pill.hidden = false;
    }
  }

  /* ---------- Model ---------- */

  function groupBy(rows, key) {
    var out = {};
    (rows || []).forEach(function (row) {
      (out[row[key]] = out[row[key]] || []).push(row);
    });
    return out;
  }

  function toSet(list) {
    var set = {};
    (list || []).forEach(function (id) { set[id] = true; });
    return set;
  }

  function cleanTags(tags) {
    if (!Array.isArray(tags)) return [];
    var known = [];
    var others = [];
    tags.forEach(function (tag) {
      if (typeof tag !== 'string' || !tag.trim()) return;
      if (KNOWN_TAGS.indexOf(tag) !== -1) {
        if (known.indexOf(tag) === -1) known.push(tag);
      } else if (others.indexOf(tag) === -1) {
        others.push(tag);
      }
    });
    known.sort(function (a, b) { return KNOWN_TAGS.indexOf(a) - KNOWN_TAGS.indexOf(b); });
    return known.concat(others);
  }

  function buildModel(doc) {
    var popular = doc.popular || {};
    var popularItems = toSet(popular.items);
    var popularFlavors = toSet(popular.flavors);
    var popularMixes = toSet(popular.mixes);
    var variantsByItem = groupBy(doc.variants, 'item_id');
    var modifiersByGroup = groupBy(doc.modifiers, 'group_id');
    var groups = {};
    (doc.modifier_groups || []).forEach(function (g) {
      groups[g.id] = { group: g, options: modifiersByGroup[g.id] || [] };
    });
    var linksByItem = groupBy(doc.item_modifier_groups, 'item_id');
    var itemsByCategory = groupBy(doc.items, 'category_id');
    var now = Date.now();
    var slugs = K.categorySlugs(doc); // the home page links to the same anchors

    var categories = (doc.categories || []).map(function (category) {
      var items = (itemsByCategory[category.id] || []).map(function (item) {
        var variants = variantsByItem[item.id] || [];
        // A size price replaces the item price; the row shows the cheapest.
        var minPrice = variants.length
          ? variants.reduce(function (m, v) { return Math.min(m, v.price); }, variants[0].price)
          : item.price;
        var optionGroups = (linksByItem[item.id] || []).map(function (link) {
          return groups[link.group_id];
        }).filter(function (g) { return g && g.options.length; });
        return {
          raw: item,
          category: category,
          variants: variants,
          groups: optionGroups,
          price: minPrice,
          popular: !!popularItems[item.id],
          isNew: K.isNew(item.created_at, doc.menu_since, now),
          key: K.searchKey([item.name_ar, item.name_en, item.desc_ar, category.name_ar].join(' ')),
        };
      });
      return { raw: category, slug: slugs[category.id], items: items };
    }).filter(function (c) { return c.items.length; });

    var flavorsById = {};
    var flavors = (doc.flavors || []).map(function (f) {
      var tags = cleanTags(f.tags);
      var entry = {
        raw: f,
        tags: tags,
        popular: !!popularFlavors[f.id],
        isNew: K.isNew(f.created_at, doc.menu_since, now),
        key: K.searchKey([f.name_ar, f.name_en, f.brand].concat(tags.map(tagLabel)).join(' ')),
      };
      flavorsById[f.id] = entry;
      return entry;
    });
    var componentsByMix = groupBy(doc.mix_components, 'mix_id');
    var mixes = (doc.mixes || []).map(function (m) {
      var parts = (componentsByMix[m.id] || []).map(function (c) {
        return { flavor: flavorsById[c.flavor_id], share: c.percent_bp };
      }).filter(function (p) { return p.flavor; });
      var soldOut = m.sold_out === true || parts.some(function (p) { return p.flavor.raw.sold_out; });
      return {
        raw: m,
        parts: parts,
        soldOut: soldOut,
        popular: !!popularMixes[m.id],
        isNew: K.isNew(m.created_at, doc.menu_since, now),
        key: K.searchKey([m.name_ar, m.name_en].concat(parts.map(function (p) { return p.flavor.raw.name_ar; })).join(' ')),
      };
    }).filter(function (m) { return m.parts.length; });

    var hookahItems = [];
    var hookahGroups = [];
    var seenGroups = {};
    categories.forEach(function (c) {
      c.items.forEach(function (i) {
        if (!i.raw.is_hookah) return;
        hookahItems.push(i);
        i.groups.forEach(function (g) {
          if (seenGroups[g.group.id]) return;
          seenGroups[g.group.id] = true;
          hookahGroups.push(g);
        });
      });
    });

    return {
      doc: doc,
      categories: categories,
      flavors: flavors,
      mixes: mixes,
      hookahItems: hookahItems,
      hookahGroups: hookahGroups,
      showFlavors: hookahItems.length > 0 && flavors.length > 0,
    };
  }

  function tagLabel(tag) {
    return TAG_LABELS[tag] || tag;
  }

  /* ---------- Small builders ---------- */

  function badge(kind, text) {
    return el('span', 'badge badge-' + kind, text);
  }

  function priceNode(value) {
    return el('span', 'price', K.formatIqd(value));
  }

  /** "+3,000" kept left-to-right inside Arabic text. */
  function signedNode(value) {
    return el('span', 'signed', '+' + K.groupDigits(value));
  }

  function countText(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return n + ' ' + few;
    return n + ' ' + many;
  }

  function itemCount(n) {
    return countText(n, 'صنف واحد', 'صنفين', 'أصناف', 'صنف');
  }

  function flavorCountText(n) {
    if (n === 0) return 'لا توجد نكهات';
    return countText(n, 'نكهة واحدة', 'نكهتين', 'نكهات', 'نكهة');
  }

  // Photos load when they come within 300 px of the screen — the browser's
  // own lazy loading fetches much further ahead on slow connections.
  var lazyObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var img = entry.target;
        img.src = img.getAttribute('data-src');
        lazyObserver.unobserve(img);
      });
    }, { rootMargin: '300px 0px' })
    : null;

  function lazySrc(img, url) {
    if (lazyObserver) {
      img.setAttribute('data-src', url);
      lazyObserver.observe(img);
    } else {
      img.src = url;
    }
  }

  function thumbNode(item) {
    if (item.raw.photo) {
      var img = el('img', 'thumb');
      lazySrc(img, K.photoUrl(item.raw.photo, 480));
      img.width = 72;
      img.height = 72;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      return img;
    }
    var tile = el('span', 'thumb thumb-tile', item.raw.name_ar.charAt(0));
    tile.setAttribute('aria-hidden', 'true');
    return tile;
  }

  function svgIcon(kind) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 64');
    svg.setAttribute('aria-hidden', 'true');
    var shape = document.createElementNS(SVG_NS, 'path');
    shape.setAttribute('fill', '#f6efe4');
    if (kind === 'drop') {
      shape.setAttribute('d', 'M24 4C16 18 8 29 8 40a16 16 0 0 0 32 0C40 29 32 18 24 4z');
      svg.appendChild(shape);
      return svg;
    }
    shape.setAttribute('d', 'M24 2C10 18 6 34 12 48c3 7 8 12 12 14 4-2 9-7 12-14C42 34 38 18 24 2z');
    svg.appendChild(shape);
    var vein = document.createElementNS(SVG_NS, 'path');
    vein.setAttribute('d', 'M24 14v46');
    vein.setAttribute('stroke', 'currentColor');
    vein.setAttribute('stroke-width', '3');
    vein.setAttribute('stroke-linecap', 'round');
    svg.appendChild(vein);
    return svg;
  }

  /* ---------- List view ---------- */

  function renderList() {
    nodes.sections.textContent = '';
    nodes.tabs.textContent = '';
    model.categories.forEach(function (category) {
      var section = el('section', 'menu-section');
      section.id = 'cat-' + category.slug;
      section.setAttribute('aria-labelledby', section.id + '-title');
      var head = el('div', 'section-title-row');
      var title = el('h2', null, category.raw.name_ar);
      title.id = section.id + '-title';
      head.appendChild(title);
      category.countNode = el('p', 'count', itemCount(category.items.length));
      head.appendChild(category.countNode);
      section.appendChild(head);

      var list = el('ul', 'items');
      category.items.forEach(function (item) {
        var li = el('li');
        li.appendChild(itemRow(item));
        item.li = li;
        list.appendChild(li);
      });
      section.appendChild(list);
      category.section = section;
      nodes.sections.appendChild(section);

      var tab = el('a', 'chip', category.raw.name_ar);
      tab.href = '#' + section.id;
      tab.addEventListener('click', function (event) {
        event.preventDefault();
        if (state.query) clearSearch();
        scrollToSection(section);
        setActiveTab(tab);
      });
      category.tab = tab;
      nodes.tabs.appendChild(tab);
    });
    if (model.showFlavors) {
      var flavorsTab = el('a', 'chip', 'نكهات الأركيلة');
      flavorsTab.href = '#flavors';
      nodes.tabs.appendChild(flavorsTab);
    }
    observeSections();
  }

  function itemRow(item) {
    var raw = item.raw;
    var button = el('button', 'item-row');
    button.type = 'button';
    if (raw.sold_out) button.classList.add('is-soldout');
    button.appendChild(thumbNode(item));

    var text = el('span', 'item-text');
    text.appendChild(el('span', 'item-name', raw.name_ar));
    var desc = raw.sold_out ? 'نفد اليوم' : raw.desc_ar;
    if (desc) text.appendChild(el('span', 'item-desc', desc));
    button.appendChild(text);

    var side = el('span', 'item-side');
    side.appendChild(priceNode(item.price));
    if (raw.sold_out) {
      side.appendChild(badge('soldout', 'نفد'));
    } else {
      if (item.popular) side.appendChild(badge('popular', 'الأكثر طلباً'));
      if (item.isNew) side.appendChild(badge('new', 'جديد'));
    }
    button.appendChild(side);

    var label = raw.name_ar + '، ' + K.formatIqd(item.price) + (raw.sold_out ? '، نفد' : '');
    button.setAttribute('aria-label', label);
    button.addEventListener('click', function () { openSheet(item, button); });
    return button;
  }

  function scrollToSection(section) {
    var top = section.getBoundingClientRect().top + window.pageYOffset - (nodes.tabsBar.offsetHeight + 4);
    window.scrollTo({ top: Math.max(0, top), behavior: K.reducedMotion() ? 'auto' : 'smooth' });
    try {
      history.replaceState(history.state, '', '#' + section.id);
    } catch (e) { /* file:// or old browser */ }
  }

  function setActiveTab(tab) {
    model.categories.forEach(function (c) {
      if (c.tab === tab) c.tab.setAttribute('aria-current', 'true');
      else c.tab.removeAttribute('aria-current');
      c.tab.classList.toggle('is-active', c.tab === tab);
    });
    if (!tab) return;
    var bar = nodes.tabs.getBoundingClientRect();
    var box = tab.getBoundingClientRect();
    if (box.left < bar.left || box.right > bar.right) {
      tab.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }

  var sectionObserver = null;
  function observeSections() {
    if (!('IntersectionObserver' in window)) return;
    if (sectionObserver) sectionObserver.disconnect();
    sectionObserver = new IntersectionObserver(function () {
      if (state.view !== 'list' || state.query) return;
      // The active tab = the last section whose top passed under the tabs.
      var limit = nodes.tabsBar.offsetHeight + 24;
      var best = model.categories[0];
      model.categories.forEach(function (c) {
        if (c.section.getBoundingClientRect().top <= limit) best = c;
      });
      if (best) setActiveTab(best.tab);
    }, { rootMargin: '-80px 0px -55% 0px', threshold: [0, 0.01] });
    model.categories.forEach(function (c) { sectionObserver.observe(c.section); });
  }

  /* ---------- Search ---------- */

  function clearSearch() {
    nodes.search.value = '';
    state.query = '';
    applySearch();
  }

  function applySearch() {
    var q = K.searchKey(state.query);
    if (state.view === 'flavors') {
      renderFlavorGrid();
      renderMixes();
      return;
    }
    var shown = 0;
    model.categories.forEach(function (category) {
      var count = 0;
      category.items.forEach(function (item) {
        var match = !q || item.key.indexOf(q) !== -1;
        item.li.hidden = !match;
        if (match) count++;
      });
      category.section.hidden = count === 0;
      category.countNode.textContent = itemCount(q ? count : category.items.length);
      shown += count;
    });
    nodes.empty.hidden = shown !== 0;
    if (q) setActiveTab(null);
    var flavorMatches = 0;
    if (q && model.showFlavors) {
      model.flavors.forEach(function (f) { if (f.key.indexOf(q) !== -1) flavorMatches++; });
      model.mixes.forEach(function (m) { if (m.key.indexOf(q) !== -1) flavorMatches++; });
    }
    nodes.flavorHint.hidden = flavorMatches === 0;
    if (flavorMatches) {
      nodes.flavorHint.textContent = 'وجدنا ' + flavorCountText(flavorMatches) + ' في الأراكيل — اعرضها';
    }
  }

  var searchTimer = null;
  nodes.search.addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.query = nodes.search.value;
      if (model) applySearch();
    }, 120);
  });
  nodes.search.addEventListener('search', function () {
    state.query = nodes.search.value;
    if (model) applySearch();
  });

  /* ---------- Flavors view ---------- */

  function renderFlavorsView() {
    var hookah = model.hookahItems.map(function (i) {
      return i.raw.name_ar.replace(/^أركيلة\s+/, '') + ' ' + K.groupDigits(i.price);
    });
    nodes.hookahPrices.textContent = hookah.length ? hookah.join(' · ') + ' د.ع' : '';

    nodes.tags.textContent = '';
    var tags = [];
    model.flavors.forEach(function (f) {
      f.tags.forEach(function (t) { if (tags.indexOf(t) === -1) tags.push(t); });
    });
    tags = cleanTags(tags);
    tags.forEach(function (tag) {
      var chip = el('button', 'chip', tagLabel(tag));
      chip.type = 'button';
      chip.setAttribute('aria-pressed', 'false');
      chip.addEventListener('click', function () {
        state.tag = state.tag === tag ? null : tag;
        nodes.tags.querySelectorAll('.chip').forEach(function (c) {
          c.setAttribute('aria-pressed', c === chip && state.tag ? 'true' : 'false');
        });
        renderFlavorGrid();
      });
      nodes.tags.appendChild(chip);
    });
    nodes.tags.parentNode.hidden = tags.length === 0;

    renderFlavorGrid();
    renderMixes();

    nodes.hookahOptionList.textContent = '';
    var optionNames = [];
    model.hookahGroups.forEach(function (g) {
      g.options.forEach(function (o) {
        if (optionNames.indexOf(o.name_ar) === -1) optionNames.push(o.name_ar);
      });
    });
    optionNames.forEach(function (name) {
      nodes.hookahOptionList.appendChild(el('span', 'chip', name));
    });
    nodes.hookahOptions.hidden = optionNames.length === 0;

    var head = model.doc.head_change_price;
    if (typeof head === 'number' && head > 0) {
      nodes.headChange.textContent = 'تبديل الرأس ' + K.formatIqd(head) + ' — أخبر النادل بما تفضّله ليبدّله لك.';
    }
  }

  function renderFlavorGrid() {
    var q = K.searchKey(state.query);
    var list = model.flavors.filter(function (f) {
      if (state.tag && f.tags.indexOf(state.tag) === -1) return false;
      return !q || f.key.indexOf(q) !== -1;
    });
    nodes.flavors.textContent = '';
    list.forEach(function (f) { nodes.flavors.appendChild(flavorCard(f)); });
    var text = flavorCountText(list.length);
    if (state.tag && list.length) {
      text += ' ' + (TAG_FILTER_SUFFIX[state.tag] || '· ' + tagLabel(state.tag));
    }
    nodes.flavorCount.textContent = text;
    nodes.flavorEmpty.hidden = list.length !== 0;
  }

  function flavorCard(f) {
    var raw = f.raw;
    var li = el('li');
    var card = el('article', 'flavor-card');
    if (raw.sold_out) card.classList.add('is-soldout');
    var tile = el('div', 'flavor-tile');
    if (raw.color) tile.style.setProperty('--flavor', raw.color);
    tile.appendChild(svgIcon(f.tags.indexOf('ice') !== -1 && f.tags.length === 1 ? 'drop' : 'leaf'));
    if (raw.is_premium && raw.extra_price > 0) {
      var premium = badge('premium', 'مميزة ');
      premium.appendChild(signedNode(raw.extra_price));
      tile.appendChild(premium);
    }
    card.appendChild(tile);
    var name = el('h3', 'flavor-name', raw.name_ar);
    card.appendChild(name);
    if (f.tags.length) card.appendChild(el('p', 'flavor-tags', f.tags.map(tagLabel).join(' · ')));
    var badges = el('div', 'flavor-badges');
    if (raw.sold_out) badges.appendChild(badge('soldout', 'نفد'));
    else {
      if (f.popular) badges.appendChild(badge('popular', 'الأكثر طلباً'));
      if (f.isNew) badges.appendChild(badge('new', 'جديد'));
    }
    if (badges.childNodes.length) card.appendChild(badges);
    li.appendChild(card);
    return li;
  }

  function renderMixes() {
    var q = K.searchKey(state.query);
    var list = model.mixes.filter(function (m) { return !q || m.key.indexOf(q) !== -1; });
    nodes.mixes.textContent = '';
    nodes.mixesSection.hidden = list.length === 0;
    // «خلطات البيت» only when every mix is one; otherwise «الخلطات» and a
    // «خلطة البيت» badge on the house mixes (unless the name already says it).
    var allHouse = model.mixes.every(function (m) { return m.raw.is_house_mix === true; });
    nodes.mixesTitle.textContent = allHouse ? 'خلطات البيت' : 'الخلطات';
    var allFree = model.mixes.every(function (m) { return !m.raw.extra_price; });
    nodes.mixesNote.textContent = allFree
      ? 'خلطاتنا المجرّبة — بنفس سعر الأركيلة'
      : 'خلطاتنا المجرّبة';
    list.forEach(function (m) {
      var li = el('li');
      var card = el('article', 'mix-card');
      if (m.soldOut) card.classList.add('is-soldout');
      var top = el('div', 'mix-top');
      top.appendChild(el('h3', 'mix-name', m.raw.name_ar));
      var badges = el('span', 'flavor-badges');
      var namedHouse = K.searchKey(m.raw.name_ar).indexOf(K.searchKey('خلطة البيت')) !== -1;
      if (!allHouse && m.raw.is_house_mix === true && !namedHouse) {
        badges.appendChild(badge('house', 'خلطة البيت'));
      }
      if (m.soldOut) badges.appendChild(badge('soldout', 'نفد'));
      else {
        if (m.popular) badges.appendChild(badge('popular', 'الأكثر طلباً'));
        if (m.isNew) badges.appendChild(badge('new', 'جديد'));
      }
      if (m.raw.extra_price > 0) {
        var extra = badge('premium', '');
        extra.appendChild(signedNode(m.raw.extra_price));
        badges.appendChild(extra);
      }
      if (badges.childNodes.length) top.appendChild(badges);
      card.appendChild(top);

      var bar = el('div', 'mix-bar');
      bar.setAttribute('aria-hidden', 'true');
      var legend = el('ul', 'mix-legend');
      m.parts.forEach(function (p) {
        var pct = Math.round(p.share / 100);
        var seg = el('span');
        seg.style.setProperty('width', pct + '%');
        if (p.flavor.raw.color) seg.style.setProperty('--flavor', p.flavor.raw.color);
        bar.appendChild(seg);
        var item = el('li');
        var dot = el('span', 'dot');
        if (p.flavor.raw.color) dot.style.setProperty('--flavor', p.flavor.raw.color);
        item.appendChild(dot);
        item.appendChild(el('span', null, p.flavor.raw.name_ar + ' ' + pct + '٪'));
        legend.appendChild(item);
      });
      card.appendChild(bar);
      card.appendChild(legend);
      li.appendChild(card);
      nodes.mixes.appendChild(li);
    });
  }

  /* ---------- Views (hash routing) ---------- */

  function loadFlavorHero() {
    var hero = $('[data-flavor-hero]');
    if (!hero || hero.getAttribute('src')) return;
    hero.sizes = '(min-width: 760px) 720px, calc(100vw - 32px)';
    hero.srcset = K.photoUrl('hookah-hero', 480) + ' 480w, ' + K.photoUrl('hookah-hero', 1200) + ' 928w';
    hero.src = K.photoUrl('hookah-hero', 480);
  }

  function route() {
    if (!model) return;
    var hash = window.location.hash;
    var wantFlavors = hash === '#flavors' && model.showFlavors;
    var next = wantFlavors ? 'flavors' : 'list';
    if (next !== state.view) {
      if (next === 'flavors') {
        state.listScroll = window.pageYOffset;
        loadFlavorHero();
      }
      state.view = next;
      nodes.list.hidden = next !== 'list';
      nodes.tabsBar.hidden = next !== 'list';
      nodes.flavorsView.hidden = next !== 'flavors';
      applySearch();
      window.scrollTo(0, next === 'flavors' ? 0 : state.listScroll);
    }
    if (next === 'list' && hash.indexOf('#cat-') === 0) {
      var section = document.getElementById(hash.slice(1));
      if (section) scrollToSection(section);
    }
  }

  window.addEventListener('hashchange', function () {
    if (window.location.hash === '#flavors') state.enteredFlavors = true;
    route();
  });

  nodes.back.addEventListener('click', function (event) {
    event.preventDefault();
    if (state.enteredFlavors) {
      state.enteredFlavors = false;
      history.back();
      return;
    }
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (e) { /* ignore */ }
    route();
  });

  /* ---------- Item sheet ---------- */

  var sheet = {
    open: false,
    item: null,
    opener: null,
    qty: 1,
    pushed: false,
    title: $('[data-sheet-title]'),
    desc: $('[data-sheet-desc]'),
    photo: $('[data-sheet-photo]'),
    img: $('[data-sheet-img]'),
    badges: $('[data-sheet-badges]'),
    soldout: $('[data-sheet-soldout]'),
    options: $('[data-sheet-options]'),
    qtyNode: $('[data-qty]'),
    minus: $('[data-qty-minus]'),
    plus: $('[data-qty-plus]'),
    total: $('[data-sheet-total]'),
    close: $('[data-sheet-close]'),
    flavors: $('[data-sheet-flavors]'),
  };

  function optionHint(min, max) {
    if (max <= 1) return min >= 1 ? 'اختر واحداً' : 'اختياري';
    if (min >= 1) return 'اختر من ' + min + ' إلى ' + max;
    return 'اختياري، حتى ' + max;
  }

  /**
   * One option group. kind: 'radio' (exactly one), 'checkbox' (several) or
   * 'one-or-none' (at most one, and a second tap clears it — checkboxes
   * that uncheck each other, since a radio can't be cleared).
   */
  function optionGroup(title, hint, name, kind, entries, onChange) {
    var fieldset = el('fieldset', 'opt-group');
    var legend = el('legend');
    legend.appendChild(el('span', 'opt-title', title));
    // Read as «الحجم، اختار واحد», not «الحجماختار واحد».
    legend.appendChild(el('span', 'visually-hidden', '، '));
    legend.appendChild(el('span', 'opt-hint', hint));
    fieldset.appendChild(legend);
    var chips = el('div', 'opt-chips');
    entries.forEach(function (entry, index) {
      var label = el('label');
      var input = el('input');
      input.type = kind === 'radio' ? 'radio' : 'checkbox';
      input.name = name;
      input.value = String(index);
      input.checked = !!entry.checked;
      input.disabled = !!entry.disabled;
      input.addEventListener('change', function () {
        if (kind === 'one-or-none' && input.checked) {
          chips.querySelectorAll('input').forEach(function (other) {
            if (other !== input) other.checked = false;
          });
        }
        onChange();
      });
      label.appendChild(input);
      var chip = el('span', 'chip', entry.label);
      if (entry.delta > 0) {
        chip.appendChild(document.createTextNode(' '));
        var delta = signedNode(entry.delta);
        delta.className = 'delta signed';
        chip.appendChild(delta);
      }
      label.appendChild(chip);
      chips.appendChild(label);
    });
    fieldset.appendChild(chips);
    return fieldset;
  }

  function sheetTotal() {
    var item = sheet.item;
    var base = item.raw.price;
    var sizeInput = sheet.options.querySelector('input[name="size"]:checked');
    if (sizeInput) base = item.variants[Number(sizeInput.value)].price;
    var extra = 0;
    item.groups.forEach(function (g, gi) {
      var inputs = sheet.options.querySelectorAll('input[name="g' + gi + '"]');
      var checked = 0;
      inputs.forEach(function (input) {
        if (input.checked) {
          extra += g.options[Number(input.value)].price_delta;
          checked++;
        }
      });
      var max = g.group.max;
      if (max > 1) {
        inputs.forEach(function (input) {
          input.disabled = !!item.raw.sold_out || (!input.checked && checked >= max);
        });
      }
    });
    return (base + extra) * sheet.qty;
  }

  function updateSheet() {
    sheet.qtyNode.textContent = String(sheet.qty);
    sheet.minus.disabled = sheet.qty <= 1 || !!sheet.item.raw.sold_out;
    sheet.plus.disabled = sheet.qty >= 20 || !!sheet.item.raw.sold_out;
    sheet.total.textContent = K.formatIqd(sheetTotal());
  }

  function openSheet(item, opener) {
    var raw = item.raw;
    sheet.item = item;
    sheet.opener = opener || null;
    sheet.qty = 1;
    sheet.title.textContent = raw.name_ar;
    sheet.desc.textContent = raw.desc_ar || '';
    sheet.desc.hidden = !raw.desc_ar;
    if (raw.photo) {
      sheet.photo.classList.remove('no-photo');
      sheet.img.src = K.photoUrl(raw.photo, 480);
      sheet.img.srcset = K.photoUrl(raw.photo, 480) + ' 480w, ' + K.photoUrl(raw.photo, 1200) + ' 1024w';
      sheet.img.sizes = '(min-width: 760px) 528px, calc(100vw - 32px)';
    } else {
      sheet.photo.classList.add('no-photo');
      sheet.img.removeAttribute('src');
      sheet.img.removeAttribute('srcset');
    }
    sheet.badges.textContent = '';
    if (raw.sold_out) sheet.badges.appendChild(badge('soldout', 'نفد'));
    else {
      if (item.popular) sheet.badges.appendChild(badge('popular', 'الأكثر طلباً'));
      if (item.isNew) sheet.badges.appendChild(badge('new', 'جديد'));
    }
    sheet.soldout.hidden = !raw.sold_out;

    sheet.options.textContent = '';
    if (item.variants.length) {
      var first = item.variants[0].price;
      sheet.options.appendChild(optionGroup('الحجم', 'اختر واحداً', 'size', 'radio',
        item.variants.map(function (v, i) {
          return { label: v.name_ar, delta: v.price - first, checked: i === 0, disabled: raw.sold_out };
        }), updateSheet));
    }
    item.groups.forEach(function (g, gi) {
      var kind = g.group.max > 1 ? 'checkbox' : (g.group.min >= 1 ? 'radio' : 'one-or-none');
      sheet.options.appendChild(optionGroup(g.group.name_ar, optionHint(g.group.min, g.group.max),
        'g' + gi, kind,
        g.options.map(function (o) {
          return { label: o.name_ar, delta: o.price_delta, checked: false, disabled: raw.sold_out };
        }), updateSheet));
    });
    sheet.flavors.hidden = !(raw.is_hookah && model.showFlavors);
    updateSheet();

    nodes.backdrop.hidden = false;
    nodes.sheet.hidden = false;
    document.documentElement.classList.add('sheet-open');
    nodes.sheet.querySelector('.sheet-scroll').scrollTop = 0;
    if (!sheet.open) {
      try {
        history.pushState({ khotarSheet: true }, '');
        sheet.pushed = true;
      } catch (e) {
        sheet.pushed = false;
      }
    }
    sheet.open = true;
    sheet.close.focus();
  }

  function closeSheet(fromHistory) {
    if (!sheet.open) return;
    sheet.open = false;
    nodes.backdrop.hidden = true;
    nodes.sheet.hidden = true;
    document.documentElement.classList.remove('sheet-open');
    if (!fromHistory && sheet.pushed) {
      sheet.pushed = false;
      history.back();
    }
    sheet.pushed = false;
    if (sheet.opener) sheet.opener.focus();
  }

  sheet.close.addEventListener('click', function () { closeSheet(false); });
  nodes.backdrop.addEventListener('click', function () { closeSheet(false); });
  sheet.minus.addEventListener('click', function () {
    if (sheet.qty > 1) sheet.qty--;
    updateSheet();
  });
  sheet.plus.addEventListener('click', function () {
    if (sheet.qty < 20) sheet.qty++;
    updateSheet();
  });
  sheet.flavors.addEventListener('click', function (event) {
    event.preventDefault();
    // Replace the sheet's history entry with the flavors page.
    sheet.open = false;
    sheet.pushed = false;
    nodes.backdrop.hidden = true;
    nodes.sheet.hidden = true;
    document.documentElement.classList.remove('sheet-open');
    try {
      history.replaceState(null, '', '#flavors');
      state.enteredFlavors = true;
    } catch (e) {
      window.location.hash = '#flavors';
    }
    route();
  });
  window.addEventListener('popstate', function () {
    if (sheet.open) closeSheet(true);
  });
  document.addEventListener('keydown', function (event) {
    if (!sheet.open) return;
    if (event.key === 'Escape') {
      closeSheet(false);
      return;
    }
    if (event.key === 'Tab') {
      // Keep the focus inside the sheet.
      var focusable = Array.prototype.filter.call(
        nodes.sheet.querySelectorAll('button, a[href], input'),
        function (node) { return !node.disabled && !node.hidden && node.offsetParent !== null; }
      );
      if (!focusable.length) return;
      var firstNode = focusable[0];
      var lastNode = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === firstNode) {
        event.preventDefault();
        lastNode.focus();
      } else if (!event.shiftKey && document.activeElement === lastNode) {
        event.preventDefault();
        firstNode.focus();
      }
    }
  });

  /* ---------- Start ---------- */

  function showUpdated(doc) {
    if (typeof doc.generated_at !== 'number') return;
    var d = new Date(doc.generated_at + 3 * 60 * 60 * 1000);
    var text = 'آخر تحديث للقائمة: ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCFullYear();
    if (doc.source === 'demo') text += ' · قائمة تجريبية (الأسعار للتجربة)';
    nodes.updated.textContent = text;
    nodes.updated.hidden = false;
  }

  function start() {
    nodes.status.hidden = false;
    nodes.status.textContent = 'لحظة، جارٍ تحميل القائمة…';
    nodes.retry.hidden = true;
    K.loadMenu().then(function (doc) {
      model = buildModel(doc);
      if (!model.categories.length) {
        nodes.status.textContent = 'القائمة فارغة حالياً — اسأل النادل.';
        return;
      }
      nodes.status.hidden = true;
      renderList();
      if (model.showFlavors) renderFlavorsView();
      showUpdated(doc);
      nodes.list.hidden = false;
      nodes.tabsBar.hidden = false;
      state.view = 'list';
      if (nodes.search.value) state.query = nodes.search.value;
      applySearch();
      route();
    }, function () {
      nodes.status.textContent = 'تعذّر تحميل القائمة. تأكد من اتصال الإنترنت وحاول مرة أخرى.';
      nodes.retry.hidden = false;
    });
  }

  nodes.retry.addEventListener('click', start);
  start();
})();
