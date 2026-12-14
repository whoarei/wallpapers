(() => {
  'use strict';
  const { t, set, text, errorText } = WallpaperI18n;
  const P = window.MatrixPoetry;
  const G = window.MatrixGlyphs, scripts = G.scripts;
  function create(runtime, wake, redraw = () => {}, options = {}) {
    const $ = id => document.getElementById(id);
    const builtins = Array.isArray(window.MATRIX_POEMS) && !window.MATRIX_POEMS.length ? [] : P.collection(window.MATRIX_POEMS);
    const original = new Map(builtins.map(p => [p.id, p]));
    const defaults = options.initialSettings || window.MATRIX_DEFAULTS || {};
    const key = 'matrix-echo.culture.v1:official';
    let storageAvailable = true, initialWarning = '';
    const clean = window.MatrixCultureConfig.culture;
    let settings = clean(defaults);
    if (options.storage !== false) try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = clean(JSON.parse(saved));
        if (!settings.importSeed || parsed.importSeed === settings.importSeed) settings = parsed;
      }
    }
    catch { storageAvailable = false; initialWarning = '本地设置未能读取，已使用内置诗词；可导出文件保留本次修改。'; }
    let clock = 0, due = 4, current = null, serial = 0, editId = null;
    let selectedFloat = null;
    let viewport = { width: innerWidth, height: innerHeight, x: 0, y: 0, door: null };
    const verseCursors = new Map(), fontReady = new Set(), floats = [];
    const poemDeck = MatrixLibrary.deck(), floatDecks = new Map(scripts.map(s => [s.id, MatrixLibrary.deck()]));
    const poemViewer = MatrixLibrary.create('poem', { render: renderManager, editable: !options.readOnly,
      excluded: () => settings.excludedPoemCollections,
      toggle: name => {
        const groups = settings.excludedPoemCollections;
        settings.excludedPoemCollections = groups.includes(name) ? groups.filter(s => s !== name) : [...groups, name];
        mutate('已更新诗词选集。');
      } });
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const verseOverlay = options.editorOnly ? null : $('poetry-echo');
    const verseText = $('echo-verse'), verseCredit = $('echo-credit');
    const verseTrack = $('poetry-track');
    const verseRows = verseTrack ? [...verseTrack.children] : [];
    const measuringText = verseTrack ? document.createElement('canvas').getContext('2d') : null;
    const graphemes = Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
    const scrollTime = reducedMotion ? 0 : .55;
    $('culture-panel').dataset.hostManaged = String(options.readOnly === true);
    $('host-settings-notice').hidden = options.readOnly !== true;
    const glyphLibrary = window.MatrixGlyphLibrary.create({ runtime, settings, notify, download, editable: !options.readOnly,
      onChange: message => { rebuildFloats(); mutate(message, false); } });
    function library() {
      const merged = new Map(builtins.map(p => [p.id, p]));
      settings.overrides.forEach(p => merged.set(p.id, p));
      settings.removed.forEach(id => merged.delete(id));
      return [...merged.values()];
    }
    function notify(message) { set($('culture-status'), message); }
    function save() {
      options.onChange?.(JSON.parse(JSON.stringify(settings)));
      if (options.storage === false || options.readOnly) return;
      try { localStorage.setItem(key, JSON.stringify(settings)); storageAvailable = true; }
      catch { storageAvailable = false; notify('本次修改已应用，但当前环境无法保存。请导出文件备份。'); }
    }
    function resetVerse() {
      current = null; due = clock + 2;
      if (verseOverlay) {
        verseOverlay.hidden = true;
        verseText.textContent = ''; verseCredit.textContent = '';
      }
    }
    function mutate(message, reset = true) {
      if (message) notify(() => (typeof message === 'function' ? message() : t(message)) +
        (options.editorOnly ? t('（保存更改后生效）') : ''));
      save(); if (reset) resetVerse(); renderManager(); wake(); paint(); redraw();
    }
    function wrapVerse(verse) {
      const { fontSize, fontFamily } = getComputedStyle(verseTrack);
      measuringText.font = `${fontSize} ${fontFamily}`;
      const width = verseTrack.clientWidth;
      const clauses = verse.split(/\n|(?<=[，。！？；：、!?;])(?=[^，。！？；：、!?;”’」』）】])/u);
      const lines = [];
      for (const clause of clauses) {
        if (measuringText.measureText(clause).width <= width) {
          lines.push(clause);
          continue;
        }
        const characters = graphemes ? Array.from(graphemes.segment(clause), entry => entry.segment) : Array.from(clause);
        let line = '';
        for (const character of characters) {
          if (line && measuringText.measureText(line + character).width > width) {
            lines.push(line);
            line = '';
          }
          line += character;
        }
        if (line) lines.push(line);
      }
      return lines;
    }
    function showVerseLine(index) {
      current.lineIndex = index;
      current.lineStarted = clock;
      current.lineHold = Math.min(5.5, 3 + Array.from(current.lines[index]).length * .08);
      verseRows.forEach((row, slot) => {
        row.textContent = current.lines[index + slot - 1] ?? '';
        row.classList.toggle('is-current', slot === 1);
      });
      verseTrack.style.transform = '';
    }
    function rewrapVerse() {
      const previous = current.lines.slice(0, current.lineIndex);
      let offset = previous.reduce((length, line) => length + line.length, 0);
      const lines = wrapVerse(current.verse);
      let index = 0;
      while (index < lines.length - 1 && offset >= lines[index].length) offset -= lines[index++].length;
      current.lines = lines;
      showVerseLine(index);
    }
    function next() {
      if (!verseOverlay) return;
      const active = library().filter(p => p.enabled && !settings.excludedPoemCollections.includes(MatrixLibrary.collection(p)));
      if (!settings.poems || !active.length) { resetVerse(); return; }
      const poem = poemDeck.next(active);
      const verseIndex = (verseCursors.get(poem.id) || 0) % poem.verses.length;
      const first = poem.verses[verseIndex], following = poem.verses[verseIndex + 1];
      const paired = following && first.length + following.length <= 60;
      const verse = paired ? `${first}\n${following}` : first;
      verseCursors.set(poem.id, verseIndex + (paired ? 2 : 1));
      verseText.textContent = verse;
      verseCredit.textContent = `—— ${poem.dynasty ? '[' + poem.dynasty + '] ' : ''}${poem.author}《${poem.title}》`;
      verseOverlay.hidden = false;
      current = { id: poem.id, verse, serial: ++serial, lines: wrapVerse(verse) };
      showVerseLine(0);
    }
    function paintVerse() {
      const elapsed = clock - current.lineStarted - current.lineHold;
      if (elapsed < 0) return;
      const following = current.lineIndex + 1;
      if (following === current.lines.length) next();
      else if (elapsed >= scrollTime) showVerseLine(following);
      else {
        const progress = elapsed / scrollTime;
        verseTrack.style.transform = `translateY(${-20 * (1 - (1 - progress) ** 3)}%)`;
      }
    }
    function rebuildFloats() {
      if (options.editorOnly) return;
      closeNote();
      $('floating-script').replaceChildren(); floats.length = 0;
      const available = scripts.filter(s => settings.scripts.includes(s.id) && fontReady.has(s.id) && glyphLibrary.active(s.id).length);
      if (!available.length || !settings.floating) return;
      const count = viewport.width < 650 ? 5 : 9;
      for (let i = 0; i < count; i++) {
        const script = available[i % available.length], el = document.createElement('button');
        el.type = 'button'; el.dataset.script = script.id;
        el.className = 'floating-glyph'; el.lang = script.lang; el.style.fontFamily = script.family;
        el.setAttribute('aria-haspopup', 'dialog'); el.setAttribute('aria-controls', 'glyph-note'); el.setAttribute('aria-expanded', 'false');
        const entries = glyphLibrary.active(script.id), entry = entries[(i * 7 + Math.floor(clock / 25)) % entries.length];
        el.textContent = entry.character;
        $('floating-script').append(el);
        const f = { el, script, entry, i, cycle: -1 };
        el.addEventListener('click', event => { event.stopPropagation(); selectedFloat === f ? closeNote(true) : showNote(f); });
        el.addEventListener('focus', () => { f.focusedAt = clock; paint(); });
        el.addEventListener('blur', () => { f.focusedAt = null; paint(); });
        floats.push(f);
      }
    }
    function closeNote(restoreFocus = false) {
      const previous = selectedFloat;
      if (!previous) return;
      selectedFloat = null; previous.selectedAt = null;
      previous.el.setAttribute('aria-expanded', 'false'); $('glyph-note').hidden = true;
      if (restoreFocus && runtime.capabilities.keyboard && previous.el.isConnected) previous.el.focus();
      paint(); wake();
    }
    function showNote(f) {
      const entry = f.entry, note = G.describe(entry);
      if (!note) return;
      closeNote(); selectedFloat = f; f.selectedAt = clock;
      f.el.setAttribute('aria-expanded', 'true');
      set($('glyph-note-title'), () => G.describe(entry, t).title);
      $('glyph-note-title').style.fontFamily = `${f.script.family}, sans-serif`;
      set($('glyph-note-reading'), () => G.describe(entry, t).reading);
      $('glyph-note-reading').hidden = !note.reading;
      $('glyph-note-description').textContent = note.description;
      $('glyph-note').hidden = false; paint(); wake();
      if (runtime.capabilities.keyboard) $('close-glyph-note').focus();
    }
    function positionNote() {
      if (!selectedFloat) return;
      const { width, height, door } = viewport;
      const r = selectedFloat.el.getBoundingClientRect(), note = $('glyph-note');
      const w = note.offsetWidth, h = note.offsetHeight, gap = 12;
      const candidates = [{ x: r.right + gap, y: r.top }, { x: r.left - w - gap, y: r.top },
        { x: r.left, y: r.bottom + gap }, { x: r.left, y: r.top - h - gap },
        { x: gap, y: gap }, { x: gap, y: height - h - gap }]
        .map(p => ({ x: Math.max(gap, Math.min(width - w - gap, p.x)), y: Math.max(gap, Math.min(height - h - gap, p.y)) }));
      const position = candidates.find(p => !door || p.x + w <= door.cx - door.dw / 2 - 26 ||
        p.x >= door.cx + door.dw / 2 + 26 || p.y + h <= door.top - 26 || p.y >= door.floor + 26) || candidates[0];
      note.style.left = `${position.x}px`; note.style.top = `${position.y}px`;
    }
    $('close-glyph-note').addEventListener('click', () => closeNote(true));
    document.addEventListener('click', event => {
      if (selectedFloat && !$('glyph-note').contains(event.target) && !event.target.closest('.floating-glyph')) closeNote();
    }, true);
    function floatPosition(px, py, halfWidth, halfHeight, motion = reducedMotion ? 0 : 1) {
      const { width, height, door } = viewport;
      // Reserve the full drift/parallax envelope and text shadow, so a letter
      // can keep floating without jumping aside as it approaches the frame.
      const rx = halfWidth + 14 + motion * 23;
      const ry = halfHeight + 14 + motion * 18;
      if (width < rx * 2 || height < ry * 2) return motion ? floatPosition(px, py, halfWidth, halfHeight, 0) : null;
      px = Math.max(rx, Math.min(width - rx, px));
      py = Math.max(ry, Math.min(height - ry, py));
      if (door) {
        const left = door.cx - door.dw / 2 - 26, right = door.cx + door.dw / 2 + 26;
        const top = door.top - 26, bottom = door.floor + 26;
        if (px + rx > left && px - rx < right && py + ry > top && py - ry < bottom) {
          const candidates = [{ x: left - rx, y: py }, { x: right + rx, y: py },
            { x: px, y: top - ry }, { x: px, y: bottom + ry }]
            .filter(p => p.x >= rx && p.x <= width - rx && p.y >= ry && p.y <= height - ry);
          candidates.sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
          if (candidates.length) return { ...candidates[0], motion };
          // Large lettering on narrow screens can stay still in a safe space.
          return motion ? floatPosition(px, py, halfWidth, halfHeight, 0) : null;
        }
      }
      return { x: px, y: py, motion };
    }
    function paint() {
      if (options.editorOnly) return;
      const { width, height, x, y } = viewport;
      for (const f of floats) {
        const entries = glyphLibrary.active(f.script.id);
        if (!entries.length) { f.el.style.visibility = 'hidden'; continue; }
        const floatClock = f.selectedAt ?? f.focusedAt ?? clock;
        const phase = reducedMotion ? .5 : (floatClock / 24 + f.i * .137) % 1;
        const cycle = reducedMotion ? 0 : Math.floor(floatClock / 24 + f.i * .137);
        const fontSize = 24 * settings.scale * (f.i % 3 === 0 ? 1.2 : 1);
        if (cycle !== f.cycle || fontSize !== f.fontSize) {
          f.cycle = cycle; f.fontSize = fontSize;
          f.entry = floatDecks.get(f.script.id).next(entries);
          f.el.textContent = f.entry.character;
          set(f.el, () => t(f.script.name) + ' ' + f.el.textContent + text('，查看注释', ', view notes'), 'aria-label');
          f.el.style.fontSize = `${fontSize}px`;
          const bounds = f.el.getBoundingClientRect();
          f.halfWidth = bounds.width / 2; f.halfHeight = bounds.height / 2;
        }
        const fx = .28 + ((f.i * .347 + cycle * .113) % .63);
        const fy = .16 + ((f.i * .193 + cycle * .173) % .57);
        const position = floatPosition(width * fx, height * fy, f.halfWidth, f.halfHeight);
        f.el.style.visibility = position ? 'visible' : 'hidden';
        if (!position) continue;
        const held = f.selectedAt != null || f.focusedAt != null;
        const opacity = held ? .8 : reducedMotion ? .45 : Math.sin(phase * Math.PI) ** 2 * .65;
        f.el.style.opacity = String(opacity);
        f.el.style.pointerEvents = opacity >= .12 ? 'auto' : 'none';
        f.el.tabIndex = runtime.capabilities.keyboard && opacity >= .12 ? 0 : -1;
        const dx = reducedMotion ? 0 : Math.sin(floatClock * .13 + f.i) * 12 + x * 11;
        const dy = reducedMotion ? 0 : Math.cos(floatClock * .11 + f.i) * 10 + y * 8;
        f.el.style.transform = `translate(${position.x + dx * position.motion}px,${position.y + dy * position.motion}px) translate(-50%,-50%)`;
      }
      positionNote();
    }
    function update(dt, width, height, x, y, door) {
      const resized = (viewport.width < 650) !== (width < 650);
      const verseResized = width !== viewport.width || height !== viewport.height;
      viewport = { width, height, x, y, door }; clock += dt;
      if (resized) rebuildFloats();
      if (current) {
        if (verseResized) rewrapVerse();
        paintVerse();
      } else if (clock >= due) {
        next(); if (!current) due = clock + 5;
      }
      paint();
    }
    function upsert(poems) {
      const merged = new Map(settings.overrides.map(p => [p.id, p]));
      poems.forEach(p => merged.set(p.id, p));
      const all = new Set([...original.keys(), ...merged.keys()]);
      if (all.size > P.limits.poems) throw new Error('诗词库最多保存 100000 首，请先删除部分个人诗词。');
      settings.overrides = [...merged.values()].filter(p => !original.has(p.id) || JSON.stringify(original.get(p.id)) !== JSON.stringify(p));
      const incoming = new Set(poems.map(p => p.id));
      settings.removed = settings.removed.filter(id => !incoming.has(id));
    }
    function editor(poem = null) {
      if (!runtime.capabilities.keyboard || options.readOnly) return;
      editId = poem?.id || null; $('poem-editor').hidden = false;
      set($('editor-heading'), poem ? '编辑诗词' : '添加诗词');
      $('poem-title').value = poem?.title || ''; $('poem-author').value = poem?.author || '';
      $('poem-dynasty').value = poem?.dynasty || ''; $('poem-verses').value = poem?.verses.join('\n') || '';
      $('poem-title').focus(); $('poem-editor').scrollIntoView({ block: 'nearest' });
    }
    function button(label, action, pressed) {
      const b = document.createElement('button'); b.type = 'button'; set(b, label);
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('click', action); return b;
    }
    function renderManager() {
      set($('poems-toggle'), '诗词 · ' + (settings.poems ? '开启' : '关闭'));
      set($('floating-toggle'), '悬浮文字 · ' + (settings.floating ? '开启' : '关闭'));
      $('poems-toggle').setAttribute('aria-pressed', String(settings.poems));
      $('floating-toggle').setAttribute('aria-pressed', String(settings.floating));
      set($('floating-size'), () => text(`字号 · ${settings.scale} 倍`, `Size · ${settings.scale}×`));
      document.querySelectorAll('[data-script]').forEach(el => { el.checked = settings.scripts.includes(el.dataset.script); });
      const poems = library(), list = $('poem-list'); list.replaceChildren();
      const count = `${poems.filter(p => p.enabled && !settings.excludedPoemCollections.includes(MatrixLibrary.collection(p))).length} / ${poems.length}`;
      set($('poem-count'), () => count + text(' 首启用', ' enabled'));
      for (const poem of poemViewer.page(poems)) {
        const row = document.createElement('div'); row.className = 'poem-row'; row.dataset.poemId = poem.id;
        const summary = document.createElement('div'), title = document.createElement('b'), detail = document.createElement('p');
        title.textContent = poem.title;
        set(detail, () => `${MatrixLibrary.label(poem.dynasty)} ${poem.author} · ${poem.verses.length}${text(' 条', ' lines')} · ${MatrixLibrary.label(MatrixLibrary.collection(poem))} · ${t(original.has(poem.id) ? '内置' : '个人')}`);
        summary.title = poem.source || '';
        summary.append(title, detail);
        if (options.readOnly) { row.append(summary); list.append(row); continue; }
        const actions = document.createElement('div'); actions.className = 'row-actions';
        actions.append(button(poem.enabled ? '已启用' : '已停用', () => { upsert([{ ...poem, enabled: !poem.enabled }]); mutate(); }, poem.enabled));
        if (runtime.capabilities.keyboard) actions.append(button('编辑', () => editor(poem)));
        actions.append(button('删除', () => {
          settings.overrides = settings.overrides.filter(p => p.id !== poem.id);
          if (original.has(poem.id) && !settings.removed.includes(poem.id)) settings.removed.push(poem.id);
          if (editId === poem.id) $('poem-editor').hidden = true;
          mutate(() => text(`已删除《${poem.title}》。`, `Deleted “${poem.title}”.`) +
            (original.has(poem.id) ? t('可通过恢复内置诗词找回。') : ''));
        }));
        row.append(summary, actions); list.append(row);
      }
    }
    function togglePanel(open = $('culture-panel').hidden) {
      if (open) closeNote();
      $('culture-panel').hidden = !open; $('culture').setAttribute('aria-expanded', String(open));
      if (runtime.capabilities.keyboard) (open ? $('close-culture') : $('culture')).focus();
      wake();
    }
    $('culture').addEventListener('click', () => togglePanel());
    $('close-culture').addEventListener('click', () => togglePanel(false));
    $('poems-toggle').addEventListener('click', () => { settings.poems = !settings.poems; mutate(); });
    $('floating-toggle').addEventListener('click', () => { settings.floating = !settings.floating; rebuildFloats(); mutate('', false); });
    $('floating-size').addEventListener('click', () => { const values = [1, 1.5, 2, 2.5, 3]; settings.scale = values[(values.indexOf(settings.scale) + 1) % values.length]; mutate('', false); });
    document.querySelectorAll('[data-script]').forEach(el => el.addEventListener('change', () => {
      settings.scripts = [...document.querySelectorAll('[data-script]:checked')].map(el => el.dataset.script);
      rebuildFloats(); mutate('', false);
    }));
    $('next-verse').addEventListener('click', () => {
      if (current && current.lineIndex + 1 < current.lines.length) {
        showVerseLine(current.lineIndex + 1);
        wake();
        return;
      }
      if (!library().some(p => p.enabled)) { notify('请先启用或添加一首诗词。'); return; }
      settings.poems = true; next(); mutate('', false);
    });
    $('add-poem').addEventListener('click', () => editor());
    $('cancel-edit').addEventListener('click', () => { $('poem-editor').hidden = true; editId = null; });
    $('poem-editor').addEventListener('submit', event => {
      event.preventDefault(); if (!runtime.capabilities.keyboard || options.readOnly) return;
      try {
        const old = library().find(p => p.id === editId);
        const poem = P.normalize({ ...old, ...(editId ? { id: editId } : {}), title: $('poem-title').value,
          author: $('poem-author').value, dynasty: $('poem-dynasty').value,
          verses: $('poem-verses').value.split(/\r?\n/).filter(v => v.trim()), enabled: old?.enabled ?? true });
        if (!editId && library().some(p => p.id === poem.id)) throw new Error('相同篇名和作者的诗词已存在，请直接编辑或使用 JSON 导入更新。');
        upsert([poem]); poemViewer.reveal(poem); $('poem-editor').hidden = true; editId = null; mutate(() => text(`已保存《${poem.title}》。`, `Saved “${poem.title}”.`));
      } catch (error) { notify(() => errorText(error)); }
    });
    $('restore-poems').addEventListener('click', () => { $('restore-confirm').hidden = false; });
    $('cancel-restore').addEventListener('click', () => { $('restore-confirm').hidden = true; });
    $('confirm-restore').addEventListener('click', () => {
      settings.overrides = settings.overrides.filter(p => !original.has(p.id)); settings.removed = []; settings.excludedPoemCollections = [];
      $('restore-confirm').hidden = true; $('poem-editor').hidden = true; editId = null; mutate('已恢复内置诗词，个人新增诗词已保留。');
    });
    function download(blob, name) {
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    const json = value => JSON.stringify(value, null, 2) + '\n';
    function filename(poem) {
      const existing = window.MATRIX_POEM_FILES?.[poem.id];
      return typeof existing === 'string' && /^[a-z0-9][a-z0-9-]{0,63}\.json$/.test(existing) ? existing : poem.id + '.json';
    }
    const sourceFiles = () => library().map(p => ({ name: `content/poems/${filename(p)}`, data: json(p) }));
    $('export-poems').addEventListener('click', () => { if (runtime.capabilities.keyboard) download(new Blob([json(library())], { type: 'application/json' }), 'matrix-poems.json'); });
    $('export-repository').addEventListener('click', () => {
      if (!runtime.capabilities.keyboard) return;
      download(MatrixArchive.zip(sourceFiles()), 'matrix-poems-repository.zip');
      notify('ZIP 内每首诗词对应一个 JSON，内置作品保留原文件名。将文件加入仓库的 content/poems/，下次发布自动带入。');
    });
    $('import-poems').addEventListener('click', () => { if (runtime.capabilities.keyboard && !options.readOnly) $('poem-file').click(); });
    $('poem-file').addEventListener('change', async event => {
      if (!runtime.capabilities.keyboard || options.readOnly) return;
      const files = [...event.target.files]; event.target.value = '';
      if (!files.length) return;
      try {
        if (files.length > P.limits.poems || files.reduce((n, f) => n + f.size, 0) > P.limits.bytes) throw new Error('一次最多导入 100000 首作品，总大小不超过 32 MiB。');
        const poems = [], ids = new Set();
        for (const file of files) {
          let entries;
          try { entries = P.collection(JSON.parse((await file.text()).replace(/^\uFEFF/, ''))); }
          catch (error) { throw Object.assign(new Error(`${file.name}：${error.message}`), { english: () => `${file.name}: ${errorText(error)}` }); }
          for (const poem of entries) {
            if (ids.has(poem.id)) throw Object.assign(new Error(`${file.name}：本批文件包含重复 id：${poem.id}`), { english: () => `${file.name}: duplicate ID ${poem.id}` });
            ids.add(poem.id); poems.push(poem);
          }
        }
        upsert(poems); if (poems.length === 1) poemViewer.reveal(poems[0]); mutate(() => text(`已导入 ${poems.length} 首诗词，重复 id 已更新。`, `Poems imported: ${poems.length}. Matching IDs updated.`));
      } catch (error) { notify(() => t('导入失败，诗词库未更改。') + errorText(error)); }
    });
    $('export-wallpaper').addEventListener('click', async () => {
      if (!runtime.capabilities.keyboard) return;
      const b = $('export-wallpaper'), snapshot = JSON.parse(JSON.stringify(settings));
      b.disabled = true; notify('正在打包诗词、文字、设置与离线字体…');
      try {
        const names = ['index.html', 'matrix.css', 'matrix.js', 'culture.js', 'culture-config.js', 'settings.html', 'settings.template.html', 'settings-page.js', 'settings-page.css', 'settings-base.css', 'glyphs.js', 'glyphs.generated.js', 'glyph-library.js', 'poetry.js', 'poems.generated.js', 'archive.js', 'wallpaper-runtime.js', 'wallpaper-i18n.js', 'en.js', 'content-loader.js', 'library-tools.js',
          'module.json', 'cover.jpg', 'fonts/Seal.woff', 'fonts/WenKai.woff', 'fonts/Yi.woff', 'fonts/Tibetan.woff',
          'fonts/Seal-OFL.txt', 'fonts/Seal-NOTICE.md', 'fonts/WenKai-OFL.txt', 'fonts/Noto-OFL.txt', 'fonts/NOTICE.md',
          'content/SOURCES.md', 'content/import-report.json', 'content/common-hanzi.txt', 'content/licenses/chinese-poetry-MIT.txt', 'content/licenses/chinese-xinhua-MIT.txt',
          'content/licenses/Unicode-license.txt',
          ...(window.MatrixContent?.files || [])];
        const files = await Promise.all(names.map(async name => {
          const response = await fetch(new URL(name, location.href));
          if (!response.ok) throw Object.assign(new Error(`无法读取 ${name}`), { english: () => `Cannot read ${name}` });
          return { name, data: new Uint8Array(await response.arrayBuffer()) };
        }));
        files.push({ name: 'settings.js', data: 'window.MATRIX_DEFAULTS = ' + json({ ...snapshot, importSeed: 'configured-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) }) + ';\n' });
        download(MatrixArchive.zip(files), 'matrix-echo-configured.zip');
        notify('已导出已配置壁纸。在壁纸盒子的「设置 → 导入壁纸」中导入此 ZIP 即可。');
      } catch (error) { notify(() => text(`导出失败：${error.message}。请在独立预览或本地网页服务中重试。`, `Export failed. ${errorText(error)}. Try again in preview or on a local web server.`)); }
      finally { b.disabled = false; }
    });
    document.addEventListener('keydown', event => {
      if (runtime.capabilities.keyboard && selectedFloat && event.key === 'Escape') {
        event.preventDefault(); closeNote(true); return;
      }
      if (options.editorOnly || !runtime.capabilities.keyboard || $('culture-panel').hidden) return;
      if (event.key === 'Escape') { event.preventDefault(); togglePanel(false); }
    });
    if (!options.editorOnly) for (const script of scripts) {
      document.fonts.load(`32px ${script.family}`, script.sample).then(faces => {
        if (!faces.length) throw new Error('font missing');
        fontReady.add(script.id);
        if (script.id === 'kai' && current) rewrapVerse();
        rebuildFloats(); paint(); if (!runtime.paused) redraw();
      }).catch(() => notify(() => text(`${script.name}字体未能加载，请检查壁纸文件是否完整。`, `Could not load the ${t(script.name)} font. Check the wallpaper files.`)));
    }
    // Import a configured package once, then keep its personal additions under
    // the official stable key so later library updates can load them as well.
    renderManager(); if (settings.importSeed) save(); if (initialWarning) notify(initialWarning);
    function applySettings(value) {
      const next = clean(value);
      if (JSON.stringify(settings) === JSON.stringify(next)) {
        if (options.editorOnly) {
          editId = null; $('poem-editor').hidden = true; $('restore-confirm').hidden = true;
          glyphLibrary.reload(); renderManager();
        }
        return false;
      }
      const reset = JSON.stringify([settings.poems, settings.overrides, settings.removed, settings.excludedPoemCollections]) !== JSON.stringify([next.poems, next.overrides, next.removed, next.excludedPoemCollections]);
      Object.assign(settings, next); if (reset) resetVerse();
      editId = null; $('poem-editor').hidden = true; $('restore-confirm').hidden = true;
      glyphLibrary.reload(); rebuildFloats(); renderManager(); paint(); redraw(); return true;
    }
    return Object.freeze({ update, togglePanel, applySettings,
      getState: ({ includeLibrary = true } = {}) => ({ clock, current: current ? { ...current, lines: [...current.lines] } : null,
      settings: includeLibrary ? JSON.parse(JSON.stringify(settings)) : { poems: settings.poems, floating: settings.floating, scale: settings.scale, scripts: [...settings.scripts] },
      ...(includeLibrary ? { poems: library(), glyphs: glyphLibrary.list() } : {}), fontReady: [...fontReady],
      floatingCount: floats.length, annotation: selectedFloat ? { script: selectedFloat.script.id, character: selectedFloat.el.textContent } : null,
      storageAvailable, panelOpen: !$('culture-panel').hidden }) });
  }
  window.MatrixCulture = Object.freeze({ create });
})();
