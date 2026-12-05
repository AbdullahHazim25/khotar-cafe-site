/*
 * Runs in <head>, before the page is drawn (M51 v2): marks <html> with
 * "scrolly-js" so the CSS pins the scroll scenes from the first paint (no
 * layout jump). If js/scrolly.js has not started by the time the page is
 * parsed (blocked, failed to download, an error), the mark goes again and
 * the scenes stay static with every step shown.
 */
(function () {
  'use strict';

  var root = document.documentElement;
  if (!root.classList) return;
  root.classList.add('scrolly-js');
  document.addEventListener('DOMContentLoaded', function () {
    if (!window.KhotarScrolly) root.classList.remove('scrolly-js');
  });
})();
