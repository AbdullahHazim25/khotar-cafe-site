/*
 * Scroll scenes of the home page (M51 v2): a pinned stage whose picture is a
 * frame sequence drawn on a <canvas> by scroll position, with the text in
 * steps.
 *
 * Frames come in ONE pack per scene and screen size (assets/seq/<name>/d.seq
 * = desktop 16:9, m.seq = phone 4:5; format in website/tools/make_seq.py),
 * read while it streams in. The pack is ordered coarse to fine, so a half
 * loaded pack already covers the whole scroll, and the other scenes' packs
 * follow one after another once the first is in. Frames are decoded off
 * the main thread (createImageBitmap) in a window around the shown frame,
 * and the two decoded frames on either side of the scroll position are
 * blended by the fraction between them, so the motion is smooth even
 * between frames — and while a pack is still on its coarse frames. sw.js
 * keeps the packs on the device between visits.
 *
 * No library. The layout lives in CSS (tall section + sticky stage, only
 * without reduced motion and on screens at least 521 px tall — the same
 * query as ACTIVE below — and while <html> has "scrolly-js", which
 * js/early.js removes again unless this file sets window.KhotarScrolly);
 * this file only picks the frame and the step. The poster <img> (frame 1)
 * stays under the canvas: with Data Saver / 2G, the pause button, an old
 * browser or before the first frame is decoded, the poster shows and the
 * steps still change.
 */
(function () {
  'use strict';

  var K = window.Khotar;
  var sections = Array.prototype.slice.call(document.querySelectorAll('[data-scrolly]'));
  if (!sections.length || !window.requestAnimationFrame || !window.matchMedia) return;

  // Must match the CSS: the scenes are pinned only here, static elsewhere.
  var ACTIVE = window.matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 521px)');
  var SMALL = window.matchMedia('(max-width: 760px)');
  var SMOOTH_MS = 110; // time constant of the eased frame (lower = snappier)
  var DECODE_AHEAD = 14; // frames decoded ahead in the scroll direction…
  var DECODE_BEHIND = 6; // …and behind
  var KEEP = 16; // decoded frames farther than this from the shown one are let go
  var RETRIES = 3; // a failed or cut pack is fetched again after 2 s, 6 s, 18 s
  var DECODES = 3; // decodes at once
  // Frames need createImageBitmap (decoded off the main thread, no blob:
  // URL for the CSP); without it the posters stay.
  var noFrames = K.saveData() || typeof window.createImageBitmap !== 'function' ||
      typeof window.fetch !== 'function' || typeof window.Blob !== 'function';
  var paused = K.motionPaused();
  var scenes = sections.map(makeScene);
  var running = false;
  var lastTick = 0;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function makeScene(section) {
    var scene = {
      section: section,
      name: section.getAttribute('data-scrolly'),
      focal: Number(section.getAttribute('data-focal')) || 0.5,
      stage: section.querySelector('.scrolly-stage'),
      poster: section.querySelector('.scrolly-poster'),
      canvas: section.querySelector('canvas'),
      steps: Array.prototype.slice.call(section.querySelectorAll('.scrolly-step')),
      bar: section.querySelector('.scrolly-progress span'),
      hint: section.querySelector('.scroll-hint'),
      onScreen: section.hasAttribute('data-eager'),
      near: section.hasAttribute('data-eager'),
      set: null, // the frames of the current screen size, see startLoading
      current: 0, // eased frame position (fractional)
      target: 0,
      drawnAt: NaN, // frame position last drawn
      dirty: true, // redraw at the next tick (a frame was decoded)
      snap: true, // jump straight to the scroll position (no fast-forward)
      step: -1,
      progress: 0,
    };
    scene.ctx = scene.canvas ? scene.canvas.getContext('2d', { alpha: false }) : null;
    // A link focused in a hidden step (keyboard, screen reader): show the
    // step at once, then scroll the page to it — deferred, because the
    // browser's own scroll to the focused element comes first and would win.
    scene.steps.forEach(function (step, i) {
      step.addEventListener('focusin', function () {
        if (!ACTIVE.matches || scene.step === i) return;
        showStep(scene, i);
        window.setTimeout(function () {
          scrollToStep(scene, i);
          measure(scene);
          setStep(scene);
        }, 0);
      });
    });
    return scene;
  }

  /* ---- Loading: one pack per scene, read as it streams in ---- */

  function wantedDir() {
    return SMALL.matches ? 'm' : 'd';
  }

  function startLoading(scene) {
    if (noFrames || paused || !scene.ctx || !ACTIVE.matches) return;
    var dir = wantedDir();
    var old = scene.set;
    if (old && old.dir === dir && !old.failed) return;
    // A failed pack is fetched again; the frames it already gave stay
    // until the new copy brings them.
    var kept = old && old.dir === dir && old.failed ? old.blobs : [];
    if (old) dropSet(scene);
    var set = {
      dir: dir,
      count: Number(scene.section.getAttribute('data-frames-' + dir)) || 0,
      w: 0,
      h: 0,
      blobs: kept.slice(), // compressed frames, by index
      bitmaps: {}, // decoded frames near the shown one, by index
      decoding: {},
      decodeActive: 0,
      complete: false,
      failed: false,
      controller: typeof window.AbortController === 'function' ? new window.AbortController() : null,
    };
    scene.set = set;
    scene.drawnAt = NaN;
    scene.dirty = true;
    scene.snap = true;
    var url = 'assets/seq/' + scene.name + '/' + dir + '.seq';
    var init = set.controller ? { signal: set.controller.signal } : {};
    window.fetch(url, init).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      var parser = packParser(scene, set);
      if (response.body && typeof response.body.getReader === 'function') {
        var reader = response.body.getReader();
        var read = function () {
          return reader.read().then(function (part) {
            if (scene.set !== set) return reader.cancel();
            if (part.done) return parser.end();
            parser.push(part.value);
            return read();
          });
        };
        return read();
      }
      return response.arrayBuffer().then(function (buffer) {
        parser.push(new Uint8Array(buffer));
        parser.end();
      });
    }).then(function () {
      if (scene.set !== set) return;
      scene.retries = 0;
      prefetchNext();
    }).catch(function (error) {
      if (error && error.name === 'AbortError') return;
      // A missing, broken or cut pack: what arrived stays (else the poster),
      // the steps still work, and the pack is fetched again a few times.
      if (window.console) window.console.warn('scrolly: ' + url + ' — ' + error);
      if (scene.set !== set) return;
      set.failed = true;
      scene.retries = (scene.retries || 0) + 1;
      if (scene.retries <= RETRIES) {
        window.setTimeout(function () {
          if (scene.set === set && scene.near) startLoading(scene);
        }, 2000 * Math.pow(3, scene.retries - 1));
      }
    });
  }

  /**
   * The next scene's pack follows as soon as one is in (then the next, one
   * at a time), not only once the scene is near: the hero is read for a
   * while, and a scene reached before its pack has arrived jumps between
   * its coarse frames. A scene that gets near first starts on its own.
   */
  function prefetchNext() {
    if (noFrames || paused || !ACTIVE.matches) return;
    for (var i = 0; i < scenes.length; i++) {
      var scene = scenes[i];
      if (!scene.ctx || (scene.set && !scene.set.failed)) continue;
      startLoading(scene);
      return;
    }
  }

  /** Cuts the pack into one Blob per frame as the bytes arrive. */
  function packParser(scene, set) {
    var head = null;
    var payload = null;
    var filled = 0;
    var frames = null;
    var next = 0;
    var offset = 0;

    function join(a, b) {
      if (!a) return b;
      var c = new Uint8Array(a.length + b.length);
      c.set(a, 0);
      c.set(b, a.length);
      return c;
    }

    function readHeader(bytes) {
      if (bytes.length < 8) return null;
      if (bytes[0] !== 75 || bytes[1] !== 83 || bytes[2] !== 69 || bytes[3] !== 81) {
        throw new Error('not a KSEQ pack');
      }
      var length = (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) >>> 0;
      if (bytes.length < 8 + length) return null;
      var text = '';
      for (var i = 8; i < 8 + length; i++) text += String.fromCharCode(bytes[i]);
      var info = JSON.parse(text);
      if (info.v !== 1 || !info.count || !info.frames) throw new Error('unknown pack version');
      info.headerLength = 8 + length;
      return info;
    }

    return {
      push: function (chunk) {
        if (scene.set !== set) return;
        if (!frames) {
          head = join(head, chunk);
          var info = readHeader(head);
          if (!info) return;
          frames = info.frames;
          set.count = info.count;
          set.w = info.w;
          set.h = info.h;
          // The canvas draws the frames at their own size; CSS object-fit
          // scales it like the poster (no scaling work per frame).
          scene.canvas.width = info.w;
          scene.canvas.height = info.h;
          var total = 0;
          for (var f = 0; f < frames.length; f++) total += frames[f][1];
          payload = new Uint8Array(total);
          chunk = head.subarray(info.headerLength);
          head = null;
        }
        var room = Math.min(chunk.length, payload.length - filled);
        payload.set(chunk.subarray(0, room), filled);
        filled += room;
        while (next < frames.length && offset + frames[next][1] <= filled) {
          var index = frames[next][0];
          set.blobs[index] = new window.Blob([payload.subarray(offset, offset + frames[next][1])], { type: 'image/webp' });
          offset += frames[next][1];
          next++;
          if (scene.onScreen) {
            scene.dirty = true;
            kick();
          }
        }
      },
      end: function () {
        if (scene.set !== set) return;
        if (!frames || next < frames.length) throw new Error('the pack ended early');
        set.complete = true;
        payload = null; // every frame has its own Blob now
      },
    };
  }

  /** Lets a scene's decoded frames go (a decoded desktop frame ≈ 3.7 MB). */
  function releaseBitmaps(set) {
    for (var key in set.bitmaps) {
      if (Object.prototype.hasOwnProperty.call(set.bitmaps, key)) close(set.bitmaps[key]);
    }
    set.bitmaps = {};
  }

  function dropSet(scene) {
    var set = scene.set;
    if (!set) return;
    if (set.controller && !set.complete) set.controller.abort();
    releaseBitmaps(set);
    scene.set = null;
    scene.section.classList.remove('is-live');
  }

  function close(bitmap) {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
  }

  /* ---- Decoding: a window of frames around the shown one ---- */

  function ensureDecoded(scene) {
    var set = scene.set;
    var center = Math.round(scene.current);
    var ahead = scene.target >= scene.current ? 1 : -1;
    // The nearest frames that have arrived on either side are kept even
    // when they are far: while the pack is still on its coarse frames they
    // are all there is to show — blended (draw) so the scene still moves —
    // and letting them go would decode them again and again.
    var lower = Math.floor(clamp(scene.current, 0, set.count - 1));
    var below = nearestBlob(set, lower, -1);
    var above = nearestBlob(set, Math.min(set.count - 1, lower + 1), 1);
    for (var key in set.bitmaps) {
      if (Object.prototype.hasOwnProperty.call(set.bitmaps, key) &&
          Number(key) !== below && Number(key) !== above &&
          Math.abs(Number(key) - center) > KEEP) {
        close(set.bitmaps[key]);
        delete set.bitmaps[key];
      }
    }
    var order = [center];
    for (var d = 1; d <= DECODE_AHEAD; d++) {
      order.push(center + ahead * d);
      if (d <= DECODE_BEHIND) order.push(center - ahead * d);
    }
    // The window, nearest first, up to DECODES at once.
    for (var i = 0; i < order.length && set.decodeActive < DECODES; i++) {
      var index = order[i];
      if (index < 0 || index >= set.count) continue;
      if (set.bitmaps[index] || set.decoding[index] || !set.blobs[index]) continue;
      decode(scene, set, index);
    }
    // The window has not arrived yet (the pack is still on its coarse
    // frames): decode the nearest frames that have, on both sides.
    [below, above].forEach(function (index) {
      if (index !== -1 && set.decodeActive < DECODES && !set.bitmaps[index] && !set.decoding[index]) {
        decode(scene, set, index);
      }
    });
  }

  function decode(scene, set, index) {
    set.decoding[index] = true;
    set.decodeActive++;
    window.createImageBitmap(set.blobs[index]).then(function (bitmap) {
      set.decodeActive--;
      delete set.decoding[index];
      if (scene.set !== set) {
        close(bitmap);
        return;
      }
      set.bitmaps[index] = bitmap;
      scene.dirty = true;
      kick();
    }, function (error) {
      set.decodeActive--;
      delete set.decoding[index];
      set.blobs[index] = null; // a broken frame is skipped; its neighbours stand in
      if (window.console) window.console.warn('scrolly: frame ' + index + ' of ' + scene.name + ' — ' + error);
      kick();
    });
  }

  /** The nearest decoded frame from index, going down (-1) or up (+1); -1 when none. */
  function nearestBitmap(set, index, direction) {
    for (var i = index; i >= 0 && i < set.count; i += direction) {
      if (set.bitmaps[i]) return i;
    }
    return -1;
  }

  /** The nearest arrived frame from index, going down (-1) or up (+1); -1 when none. */
  function nearestBlob(set, index, direction) {
    for (var i = index; i >= 0 && i < set.count; i += direction) {
      if (set.blobs[i]) return i;
    }
    return -1;
  }

  /* ---- Drawing ---- */

  /** The focal point of the wide frames, for the canvas and the poster alike. */
  function syncFocal(scene) {
    var position = ((wantedDir() === 'd' ? scene.focal : 0.5) * 100).toFixed(1) + '% 50%';
    if (scene.poster) scene.poster.style.objectPosition = position;
    if (scene.canvas) scene.canvas.style.objectPosition = position;
  }

  /**
   * Draws the frame at the fractional position: the decoded frame at or
   * below it, then the one above it on top with the position between them
   * as opacity — no visible steps between frames. Once the pack is in those
   * are frames i and i + 1; while it is still on its coarse frames they are
   * the nearest ones that have arrived (frame 16 fading into frame 32), so
   * the scene moves instead of jumping. Returns false when nothing is
   * decoded yet.
   */
  function draw(scene) {
    var set = scene.set;
    var ctx = scene.ctx;
    var position = clamp(scene.current, 0, set.count - 1);
    var i0 = Math.floor(position);
    var i1 = Math.min(set.count - 1, i0 + 1);
    var lo = nearestBitmap(set, i0, -1);
    var hi = nearestBitmap(set, i1, 1);
    if (lo === -1 && hi === -1) return false;
    if (lo === -1) lo = hi;
    if (hi === -1) hi = lo;
    var fraction = hi > lo ? (position - lo) / (hi - lo) : 0;
    ctx.globalAlpha = 1;
    ctx.drawImage(set.bitmaps[lo], 0, 0, set.w, set.h);
    if (hi !== lo && fraction > 0.01) {
      ctx.globalAlpha = fraction;
      ctx.drawImage(set.bitmaps[hi], 0, 0, set.w, set.h);
      ctx.globalAlpha = 1;
    }
    if (lo !== i0 || hi !== i1) scene.dirty = true; // keep asking for the right frames
    if (!scene.section.classList.contains('is-live')) scene.section.classList.add('is-live');
    return true;
  }

  /* ---- Scroll ---- */

  /** The sticky stage's `top` (under the header) and height. */
  function layout(scene) {
    scene.stageTop = parseFloat(window.getComputedStyle(scene.stage).top) || 0;
    scene.stageHeight = scene.stage.offsetHeight;
  }

  function measure(scene) {
    if (scene.stageTop === undefined) layout(scene);
    var rect = scene.section.getBoundingClientRect();
    var travel = rect.height - scene.stageHeight;
    scene.progress = travel > 0 ? clamp((scene.stageTop - rect.top) / travel, 0, 1) : 0;
  }

  function setStep(scene) {
    var n = scene.steps.length;
    var step = Math.min(n - 1, Math.floor(scene.progress * n));
    if (step !== scene.step) showStep(scene, step);
  }

  function showStep(scene, step) {
    scene.step = step;
    scene.steps.forEach(function (node, i) {
      node.classList.toggle('is-active', i === step);
    });
  }

  function scrollToStep(scene, i) {
    layout(scene);
    var rect = scene.section.getBoundingClientRect();
    var travel = rect.height - scene.stageHeight;
    if (travel <= 0) return;
    var top = window.pageYOffset + rect.top - scene.stageTop + travel * (i + 0.5) / scene.steps.length;
    // Instantly, not with the page's smooth scrolling: the focus ring must
    // be on screen now.
    var style = document.documentElement.style;
    var before = style.scrollBehavior;
    style.scrollBehavior = 'auto';
    window.scrollTo(0, Math.round(top));
    style.scrollBehavior = before;
  }

  function tick(now) {
    var dt = lastTick ? Math.min(64, Math.max(1, now - lastTick)) : 16;
    lastTick = now;
    var busy = false;
    if (ACTIVE.matches) {
      scenes.forEach(function (scene) {
        if (!scene.onScreen) return;
        measure(scene);
        setStep(scene);
        if (scene.bar) scene.bar.style.transform = 'scaleX(' + scene.progress.toFixed(4) + ')';
        if (scene.hint) scene.hint.classList.toggle('is-gone', scene.progress > 0.02);
        var set = scene.set;
        if (!set || paused || !set.count) return;
        scene.target = scene.progress * (set.count - 1);
        if (scene.snap) {
          scene.current = scene.target;
          scene.snap = false;
        }
        var diff = scene.target - scene.current;
        if (Math.abs(diff) < 0.002) {
          scene.current = scene.target;
        } else {
          // Frame-rate independent easing toward the scroll position.
          scene.current += diff * (1 - Math.exp(-dt / SMOOTH_MS));
          busy = true;
        }
        ensureDecoded(scene);
        if (scene.current !== scene.drawnAt || scene.dirty) {
          scene.dirty = false;
          if (draw(scene)) scene.drawnAt = scene.current;
        }
      });
    }
    running = busy;
    if (busy) window.requestAnimationFrame(tick);
    else lastTick = 0;
  }

  function kick() {
    if (running) return;
    running = true;
    window.requestAnimationFrame(tick);
  }

  function relayout() {
    scenes.forEach(function (scene) {
      layout(scene);
      syncFocal(scene);
      scene.dirty = true;
    });
    kick();
  }

  /* ---- Wiring ---- */

  if ('IntersectionObserver' in window) {
    // A scene's pack starts about one and a half screens before it arrives
    // (the hero's at once);
    // once it is that far away again its decoded frames are let go (the
    // compressed pack stays, so coming back costs no download).
    var nearObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var scene = scenes[sections.indexOf(entry.target)];
        scene.near = entry.isIntersecting;
        if (scene.near) startLoading(scene);
        else if (scene.set) releaseBitmaps(scene.set);
      });
    }, { rootMargin: '150% 0px' });
    // …and a scene is only measured and drawn while on screen.
    var visible = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var scene = scenes[sections.indexOf(entry.target)];
        if (entry.isIntersecting && !scene.onScreen) scene.snap = true;
        scene.onScreen = entry.isIntersecting;
      });
      kick();
    });
    sections.forEach(function (section) {
      nearObserver.observe(section);
      visible.observe(section);
    });
  } else {
    scenes.forEach(function (scene) {
      scene.onScreen = true;
      scene.near = true;
    });
  }

  scenes.forEach(function (scene) {
    syncFocal(scene);
    if (scene.near) startLoading(scene); // the hero at once
  });

  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('resize', relayout);

  function onMedia(query, handler) {
    if (query.addEventListener) query.addEventListener('change', handler);
    else if (query.addListener) query.addListener(handler);
  }

  // Phone ↔ desktop (a rotated tablet, a resized window): the other pack.
  // Pinned ↔ static (a phone turned to landscape, reduced motion switched
  // on): frames only while pinned.
  function reset() {
    scenes.forEach(function (scene) {
      dropSet(scene);
      scene.snap = true;
      if (scene.near) startLoading(scene);
    });
    relayout();
  }
  onMedia(SMALL, reset);
  onMedia(ACTIVE, reset);

  // The pause button: paused = the posters, no more downloads (an unfinished
  // pack is dropped and fetched again later), steps still follow the scroll.
  document.addEventListener('khotar:motion', function (event) {
    paused = event.detail.paused;
    scenes.forEach(function (scene) {
      if (paused) {
        if (scene.set && !scene.set.complete) dropSet(scene);
        else if (scene.set) releaseBitmaps(scene.set);
        scene.section.classList.remove('is-live');
      } else {
        if (scene.near) startLoading(scene);
        scene.dirty = true;
        scene.snap = true; // no fast-forward over what was scrolled while paused
      }
    });
    kick();
  });

  window.KhotarScrolly = true; // js/early.js keeps the pinned layout
  kick();
})();
