// Shared by the offline scene and the sandboxed settings page. Only original
// markup and explicitly bound UI strings are translated, never user content.
(() => {
  'use strict';
  const bindings = new WeakMap(), listeners = new Set();
  let locale, messages, keyboard = true;
  function requestedLocale() {
    const host = window.wallpaperHost;
    const value = window.wallpaperSettings?.locale ??
      (host?.protocolVersion === 1 ? host.getState().locale : null) ?? navigator.language;
    return /^zh(?:-|$)/i.test(value) ? 'zh-CN' : 'en';
  }
  function t(key, language = locale) {
    return language === 'en' && Object.hasOwn(messages, key) ? messages[key] : key;
  }
  function text(zh, en) { return locale === 'en' ? en : zh; }
  function errorText(error) {
    if (locale === 'en' && typeof error.english === 'function') return error.english(t);
    return t(String(error.message || error));
  }
  function render(node, field, source) {
    let value = typeof source === 'function' ? source() : t(source);
    if (field === 'title' && !keyboard) {
      value = value.replace(/（[^）]*）| \([^)]*\)/g, '').replace(/[；;].*$/, '');
    }
    if (field) node.setAttribute(field, value);
    else if (node.textContent !== value) node.textContent = value;
  }
  function set(node, source, field = '') {
    if (!bindings.has(node)) bindings.set(node, new Map());
    bindings.get(node).set(field, source);
    render(node, field, source);
  }
  function walk(visit) {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) visit(walker.currentNode);
  }
  function sync() {
    const next = requestedLocale();
    if (locale === next) return;
    locale = document.documentElement.lang = next;
    walk(node => bindings.get(node)?.forEach((source, field) => render(node, field, source)));
    for (const fn of listeners) fn();
  }
  function install(english) {
    messages = english;
    locale = document.documentElement.lang = requestedLocale();
    // Deferred scripts run after parsing, before scene code adds dynamic UI.
    walk(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        const raw = node.data, key = raw.trim();
        if (Object.hasOwn(messages, key)) set(node, () => raw.replace(key, () => t(key)));
      } else {
        for (const attr of ['aria-label', 'aria-valuetext', 'placeholder', 'title', 'alt', 'content']) {
          const key = node.getAttribute(attr);
          if (key && Object.hasOwn(messages, key)) set(node, key, attr);
        }
      }
    });
    window.addEventListener('wallpaperhost:statechange', sync);
    window.addEventListener('wallpapersettings:localechange', sync);
    window.addEventListener('languagechange', sync);
  }
  function setKeyboard(value) {
    keyboard = value;
    document.querySelectorAll('[title]').forEach(node => {
      const source = bindings.get(node)?.get('title');
      if (source) render(node, 'title', source);
    });
  }
  window.WallpaperI18n = Object.freeze({
    get locale() { return locale; }, install, t, text, errorText, set, setKeyboard, sync,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  });
})();
