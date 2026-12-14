(() => {
  'use strict';
  const { set, t } = WallpaperI18n;
  const sectors = [
    // Names, radio callsigns, light source, interior bounce and portrait framing.
    {
      name: '离开母星',
      file: 'home',
      code: 'TERRA',
      sun: [0.871, 0.307],
      lighting: [1, 0.99, 1.08],
      focus: -0.2,
    },
    {
      name: '穿越星环',
      file: 'ring-sky',
      code: 'HALO',
      sun: [0.133, 0.366],
      lighting: [1, 1, 1],
      focus: 0.238,
    },
    {
      name: '星云之海',
      file: 'veil',
      code: 'VEIL',
      sun: [0.731, 0.45],
      lighting: [0.91, 0.8, 1.32],
      focus: 0.245,
    },
    {
      name: '小行星带',
      file: 'belt',
      code: 'VESTA',
      sun: [0.078, 0.6],
      lighting: [0.75, 0.83, 1],
      focus: 0.262,
    },
    {
      name: '黑洞边缘',
      file: 'event',
      code: 'UMBRA',
      sun: [0.369, 0.514],
      lighting: [1.18, 0.85, 0.7],
      focus: -0.18,
    },
    { name: '曲速跃迁', file: null, code: 'WARP', sun: [0.5, 0.4], lighting: [0.5, 0.87, 1.25], focus: 0 },
    {
      name: '未知文明',
      file: 'haven',
      code: 'ELYRA',
      sun: [0.641, 0.493],
      lighting: [1.05, 1, 1.1],
      focus: 0.177,
    },
  ];
  const paths = [...sectors.map((s) => s.file), 'canopy'];
  const imageURL = (name) => window.embeddedPNG?.[name] || 'assets/' + name + '.png';
  const $ = (id) => document.getElementById(id);
  const rt = window.WallpaperRuntime;
  const speeds = [0.5, 1, 2, 4],
    qualities = ['省电', '标准', '高清'];
  const store = 'across-the-stars.v1';
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(store)) || {};
  } catch {
    /* private mode */
  }
  const number = (v, max, fallback) => (Number.isFinite(v) && v >= 0 && v < max ? v : fallback);
  const sceneLength = (id) => (id === 5 ? 18 : 240);
  const sector = Number.isInteger(saved.sector) ? number(saved.sector, 7, 1) : 1;
  const visited = new Set(
    Array.isArray(saved.visited) ? saved.visited.filter((n) => Number.isInteger(n) && sectors[n]) : []
  );
  visited.add(sector);
  const state = {
    sector,
    elapsed: number(saved.elapsed, sceneLength(sector), 0),
    duration: sceneLength(sector),
    time: 0,
    frames: 0,
    travel: 0,
    distance: number(saved.distance, 1e9, 0),
    speed: speeds.includes(saved.speed) ? saved.speed : 1,
    lamps: [0, 0.45, 1].includes(saved.lamps) ? saved.lamps : 1,
    proximity: 0,
    local: saved.local !== false,
    clock: '',
    signal: sectors[sector].code,
    meteor: -1,
    scan: 0,
    drift: false,
    warp: sector === 5 ? 1 : 0,
    lookX: 0,
    lookY: 0,
    refresh: true,
  };
  let auto = saved.auto !== false,
    follow = saved.follow !== false;
  let quality = Number.isInteger(saved.quality) ? number(saved.quality, 3, 1) : 1;
  let manualPause = false,
    targetX = 0,
    targetY = 0,
    destination = null;
  let nearConsole = false;
  let idle,
    tip,
    saveTime = 0,
    last = null,
    frame = 0,
    lastClock = -1,
    renderer;
  const stops = [];
  let meteorTime = 95 + Math.random() * 46;
  function updateLog() {
    $('visited').textContent = visited.size + ' / ' + sectors.length;
    $('distance').textContent = Math.trunc(state.distance).toLocaleString('en-US') + ' km';
  }
  function persist() {
    const { sector, elapsed, speed, distance, lamps, local } = state;
    try {
      localStorage.setItem(
        store,
        JSON.stringify({
          sector,
          elapsed,
          speed,
          distance,
          lamps,
          local,
          auto,
          follow,
          quality,
          visited: [...visited],
        })
      );
    } catch {
      /* Storage may be disabled for offline documents. */
    }
    saveTime = state.time;
  }
  function notify(message) {
    set($('note'), message);
    $('note').classList.add('show');
    clearTimeout(tip);
    tip = setTimeout(() => $('note').classList.remove('show'), 1800);
  }
  function wake() {
    clearTimeout(idle);
    document.body.classList.add('awake');
    if (!rt.capabilities.pointerMove) return;
    idle = setTimeout(() => {
      document.body.classList.remove('awake');
      document.querySelector('#deck button.lit')?.classList.remove('lit');
      targetX = targetY = 0;
      nearConsole = false;
      if (manualPause && renderer && !rt.hostPaused && !document.hidden && state.proximity > 0) {
        state.proximity = 0;
        state.refresh = true;
        draw();
      }
    }, 2400);
  }
  function refresh() {
    const s = state;
    s.refresh = true;
    set($('world'), () => t('飞船驾驶舱第一视角') + ' · ' + t(sectors[s.sector].name), 'aria-label');
    $('auto').setAttribute('aria-pressed', String(auto));
    $('look').setAttribute('aria-pressed', String(follow));
    $('pause').setAttribute('aria-pressed', String(manualPause));
    set($('pause'), manualPause ? '继续' : '暂停', 'aria-label');
    $('pause')
      .querySelector('path')
      .setAttribute('d', manualPause ? 'M7 5v14l11-7z' : 'M8 5.5v13m8-13v13');
    set($('fullscreen'), document.fullscreenElement ? '退出全屏' : '全屏', 'aria-label');
    $('fullscreen')
      .querySelector('path')
      .setAttribute(
        'd',
        document.fullscreenElement
          ? 'M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5'
          : 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5'
      );
    $('speed').querySelector('b').textContent = s.speed + '×';
    const level = s.lamps === 1 ? '微光' : s.lamps === 0 ? '熄屏' : '夜间';
    set($('lights').querySelector('b'), level);
    set($('lamps'), () => t('舱灯') + ' · ' + t(level), 'aria-label');
    set($('quality').querySelector('b'), qualities[quality]);
    set($('throttle'), () => t('航速') + ' ' + s.speed + '×', 'aria-label');
    set($('clock'), s.local ? '查看航行里程' : '查看本地时间', 'aria-label');
    document.body.classList.toggle('hold', manualPause);
    updateLog();
    for (const [i, btn] of stops.entries()) {
      btn.setAttribute('aria-current', String(i === s.sector));
      btn.classList.toggle('visited', visited.has(i) && i !== s.sector);
    }
    if (renderer && rt.paused && !document.hidden) draw();
  }
  function resize() {
    const w = Math.max(1, innerWidth),
      h = Math.max(1, innerHeight);
    // A pixel budget also bounds power use on high DPI and ultrawide displays.
    const limit = [1280 * 720, 1920 * 1080, 3840 * 2160][quality];
    renderer.resize(w, h, Math.min(devicePixelRatio || 1, Math.sqrt(limit / (w * h)), 2));
    draw();
  }
  function arrive(id) {
    state.sector = id;
    visited.add(id);
    state.signal = sectors[id].code;
    state.duration = sceneLength(id);
    state.elapsed = 0;
    state.scan = 0;
    state.warp = id === 5 ? 1 : 0;
    refresh();
    persist();
  }
  function jump(id) {
    if (!Number.isInteger(id) || !sectors[id]) return;
    if (rt.paused || !renderer) {
      destination = null;
      state.drift = false;
      arrive(id);
    } else if (destination || id !== state.sector) {
      state.drift = id !== 5 && state.sector !== 5;
      const departing = state.sector === 5 ? 1 : state.warp;
      destination = { id, phase: departing, entered: false };
    }
  }
  const next = () => jump(((destination?.id ?? state.sector) + 1) % 7);
  function scan() {
    if (!rt.canAct()) return;
    state.scan = 1;
    const info = [
      '母星轨道 · 大气层稳定',
      '冰环外缘 · 未发现其他航迹',
      '电离星云 · 信号正常',
      '碎石带 · 航道已确认',
      '引力透镜 · 保持轨道',
      '曲速场稳定',
      '双星系统 · 环形空间站没有应答',
    ];
    notify(info[state.sector]);
  }
  function action(which) {
    switch (which) {
      case 'speed':
        state.speed = speeds[(speeds.indexOf(state.speed) + 1) % speeds.length];
        break;
      case 'lights':
        state.lamps = state.lamps === 1 ? 0.45 : state.lamps === 0 ? 1 : 0;
        break;
      case 'quality':
        quality = (quality + 1) % 3;
        if (renderer) resize();
        break;
      case 'auto':
        auto = !auto;
        break;
      case 'look':
        follow = !follow;
        targetX = targetY = 0;
        break;
      case 'clock':
        state.local = !state.local;
        break;
    }
    refresh();
    persist();
  }
  function pause() {
    manualPause = !manualPause;
    rt.setUserPaused(manualPause);
    refresh();
    wake();
    persist();
  }
  async function fullscreen() {
    if (!rt.capabilities.fullscreen) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notify('当前窗口无法进入全屏');
    }
  }
  function closeAtlas() {
    $('atlas').close();
    $('atlas').hidden = true;
    // Do not send the next Space key back to the button that opened the chart.
    $('world').focus({ preventScroll: true });
    targetX = targetY = 0;
    wake();
  }
  function toggleAtlas() {
    if ($('atlas').open) return closeAtlas();
    updateLog();
    $('atlas').hidden = false;
    nearConsole = false;
    $('atlas').showModal();
    stops[state.sector].focus({ preventScroll: true });
  }
  function initNavigation() {
    // Seven stops follow the same curve as the dashed trajectory.
    const row = [63, 30, 31, 53, 29, 39, 44];
    for (const [i, s] of sectors.entries()) {
      const b = document.createElement('button');
      b.className = 'stop';
      b.style.setProperty('--x', ((i + 0.5) / 7) * 100 + '%');
      b.style.setProperty('--y', row[i] + '%');
      if (s.file) b.style.setProperty('--photo', 'url("' + imageURL(s.file) + '")');
      b.innerHTML =
        '<span class="sphere"></span><small>0' + (i + 1) + '</small><strong></strong>';
      set(b.querySelector('strong'), s.name);
      b.onclick = () => {
        closeAtlas();
        jump(i);
      };
      stops.push(b);
      $('stops').appendChild(b);
    }
    for (const name of ['speed', 'quality', 'auto', 'look', 'lights', 'clock'])
      $(name).onclick = () => action(name);
    $('atlas').addEventListener('cancel', (e) => {
      e.preventDefault();
      closeAtlas();
    });
    $('atlas').addEventListener('click', (e) => {
      if (e.target !== $('atlas')) return;
      const { left, right, top, bottom } = $('atlas').getBoundingClientRect();
      if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) closeAtlas();
    });
    $('close').onclick = closeAtlas;
    $('open').onclick = $('map').onclick = toggleAtlas;
    $('pause').onclick = pause;
    $('fullscreen').onclick = fullscreen;
    $('throttle').onclick = () => {
      action('speed');
      notify(() => t('巡航速度') + ' ' + state.speed + '×');
    };
    $('lamps').onclick = () => action('lights');
    $('jump').onclick = next;
    $('radar').onclick = scan;
    document.addEventListener('fullscreenchange', refresh);
    function revealPanel(e) {
      wake();
      nearConsole = !$('atlas').open && e.clientY / innerHeight > 0.73;
      if (rt.paused && renderer && !rt.hostPaused && state.proximity !== Number(nearConsole)) {
        state.proximity = Number(nearConsole);
        state.refresh = true;
        draw();
      }
    }
    document.addEventListener('pointerdown', revealPanel, { passive: true });
    document.addEventListener(
      'pointermove',
      (e) => {
        revealPanel(e);
        if ($('atlas').open) return;
        const btn = e.target.closest?.('#deck button');
        const old = document.querySelector('#deck button.lit');
        if (old !== btn) {
          old?.classList.remove('lit');
          btn?.classList.add('lit');
        }
        if (follow && e.pointerType !== 'touch' && rt.capabilities.pointerMove) {
          targetX = (e.clientX / innerWidth) * 2 - 1;
          targetY = (e.clientY / innerHeight) * 2 - 1;
        }
      },
      { passive: true }
    );
    document.addEventListener('keydown', (e) => {
      if (!rt.capabilities.keyboard || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === 'm') return toggleAtlas();
      if (key >= '1' && key <= '7' && key.length === 1) {
        if ($('atlas').open) closeAtlas();
        jump(Number(key) - 1);
        return;
      }
      if ($('atlas').open) return;
      if (key === ' ') {
        if (e.target.closest?.('button')?.matches(':focus-visible')) return;
        e.preventDefault();
        pause();
      }
      if (key === 'l') action('lights');
      if (key === 'd') {
        state.lamps = state.lamps === 0 ? 1 : 0;
        nearConsole = false;
        state.proximity = 0;
        refresh();
        persist();
      }
      if (key === 'f') fullscreen();
      if (key === 'arrowright') next();
      if (key === 'arrowleft') jump(((destination?.id ?? state.sector) + 6) % 7);
    });
    if (rt.mode === 'desktop' || !rt.capabilities.pointerMove) wake();
    rt.registerActions([
      {
        id: 'next',
        get label() { return t('跃迁至下一站'); },
        run: () => {
          next();
          return { destination: destination?.id ?? state.sector };
        },
      },
      {
        id: 'scan',
        get label() { return t('扫描星域'); },
        run: () => {
          scan();
          return { sector: state.sector };
        },
      },
      {
        id: 'speed',
        get label() { return t('切换航速'); },
        run: () => {
          action('speed');
          return { speed: state.speed };
        },
      },
      {
        id: 'lamps',
        get label() { return t('切换舱灯'); },
        run: () => {
          action('lights');
          return { lamps: state.lamps };
        },
      },
    ]);
  }

  function simulate(dt) {
    const s = state;
    s.time += dt;
    s.proximity += (Number(nearConsole) - s.proximity) * (1 - Math.exp(-dt * (nearConsole ? 6.5 : 2.1)));
    // A brief shower stays well above the flight path and off during jumps.
    if (s.time > meteorTime + 2) meteorTime = s.time + 110 + Math.random() * 95;
    s.meteor = destination || s.sector === 5 ? -1 : s.time - meteorTime;
    s.travel += dt * s.speed;
    s.distance = (s.distance + dt * s.speed * (s.sector === 5 ? 299792 : 7.8)) % 1e9;
    s.scan = Math.max(0, s.scan - dt / 2);
    s.lookX += (targetX - s.lookX) * (1 - Math.exp(-dt * 4.8));
    s.lookY += (targetY - s.lookY) * (1 - Math.exp(-dt * 4.8));
    if (destination) {
      destination.phase += dt * (destination.automatic ? 0.2 : 1.36);
      if (destination.phase >= 1 && !destination.entered) {
        arrive(destination.id);
        destination.entered = true;
      }
      const a = Math.min(1, destination.phase, Math.max(0, 2 - destination.phase));
      s.warp = s.sector === 5 ? 1 : a * a * (3 - 2 * a);
      if (destination.phase >= 2 || (destination.entered && s.sector === 5)) {
        destination = null;
        s.drift = false;
      }
    } else {
      s.elapsed += dt * s.speed;
      if (s.elapsed >= s.duration) {
        if (auto) {
          next();
          destination.automatic = true;
        }
        s.elapsed %= s.duration;
      }
    }
    if (s.time - saveTime > 10) persist();
  }
  function draw() {
    const tm = Date.now();
    if (lastClock !== Math.floor(tm / 1000)) {
      lastClock = Math.floor(tm / 1000);
      state.clock = new Date(tm).toTimeString().slice(0, 8);
      if ($('atlas').open) updateLog();
      state.refresh = true;
    }
    renderer.render(state);
    state.frames++;
    state.refresh = false;
  }
  function tick(now) {
    if (rt.paused) return;
    const interval = 1000 / [24, 30, 60][quality];
    if (last === null) last = now;
    const delta = now - last;
    if (delta >= interval - 0.7) {
      last = now;
      simulate(Math.min(delta / 1000, 0.25));
      draw();
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = null;
    if (!renderer) return;
    if (!rt.paused) frame = requestAnimationFrame(tick);
    else persist();
  }
  function load(name) {
    if (!name) return Promise.resolve(null);
    const img = new Image();
    img.src = imageURL(name);
    return img.decode().then(() => img);
  }
  async function start() {
    FlightDeck.setupControls();
    initNavigation();
    refresh();
    $('world').style.background = 'center / cover no-repeat url("' + imageURL('canopy') + '")';
    const images = await Promise.all(paths.map(load));
    renderer = Starfield.build($('world'), images, sectors);
    resize();
    $('world').style.background = '';
    $('world').dataset.renderer = renderer.type;
    window.addEventListener('resize', resize);
    window.addEventListener('pagehide', persist);
    window.addEventListener('pageshow', sync);
    rt.onStateChange(sync);
    sync();
    window.acrossTheStars = Object.freeze({
      getState: () => ({
        ...state,
        quality,
        auto,
        follow,
        visited: [...visited],
        paused: rt.paused,
        renderer: renderer.type,
        transition: destination?.id ?? null,
      }),
    });
  }
  function boot() {
    start().catch((e) => {
      console.error(e);
      set($('note'), '未能载入场景，请检查素材是否完整。');
      $('note').classList.add('show');
    });
  }
  // Older desktop hosts publish their capabilities at DOMContentLoaded.
  if (document.readyState === 'complete') boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
})();
