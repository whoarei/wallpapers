(() => {
  'use strict';

  function startScene() {
    const runtime = window.WallpaperRuntime;
    runtime.refresh();

    const canvas = document.getElementById('window');
    const ctx = canvas.getContext('2d', { alpha: false });
    const land = document.createElement('canvas');
    const lc = land.getContext('2d');
    const floor = document.createElement('canvas');
    const fc = floor.getContext('2d', { alpha: false });
    const cleanerLight = document.createElement('canvas').getContext('2d', { alpha: false, willReadFrequently: true });
    cleanerLight.canvas.width = 16;
    cleanerLight.canvas.height = 48;
    const cleanerTints = [];
    const weatherButton = document.getElementById('weather');
    const pauseButton = document.getElementById('pause');
    const TAU = Math.PI * 2;
    let W = 0, H = 0, horizon = 0, floorY = 0, detail = 0;
    let rain = false, paused = false, clock = 0, last = 0, drawAt = 0, frames = 0;

    function random(seed) {
      return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
        n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n;
        return ((n ^ n >>> 14) >>> 0) / 4294967296;
      };
    }

    const rnd = random(102619);
    const clouds = Array.from({ length: 10 }, () => ({
      x: rnd(), y: .07 + rnd() * .27, size: .05 + rnd() * .085,
      speed: .001 + rnd() * .0014, opacity: .10 + rnd() * .12,
      sprite: document.createElement('canvas')
    }));
    const drops = Array.from({ length: 70 }, () => ({
      x: rnd(), y: rnd(), speed: .025 + rnd() * .09,
      length: .009 + rnd() * .022, opacity: .08 + rnd() * .14
    }));
    const plantLeaves = [
      [-.42, -1.13, -.84, .18, '#91a27b'], [.36, -1.01, .99, .20, '#788d69'],
      [-.27, -1.51, -.48, .19, '#849a76'], [.32, -1.36, .59, .20, '#9eaa81'],
      [.02, -1.68, .09, .21, '#a1ad85'], [-.49, -.91, -.97, .15, '#788e6a'],
      [.12, -1.18, .38, .15, '#90a27a']
    ];

    function path(g, points, fill) {
      g.beginPath();
      g.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) g.lineTo(points[i][0], points[i][1]);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    }

    function ellipse(g, x, y, rx, ry, fill) {
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fillStyle = fill;
      g.fill();
    }

    function roundedRect(x, y, width, height, radius, fill) {
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, radius);
      ctx.fillStyle = fill;
      ctx.fill();
    }

    function smoothStep(value) {
      const t = Math.max(0, Math.min(1, value));
      return t * t * (3 - 2 * t);
    }

    function cleanerPose(time) {
      const size = Math.min(H * .045, W * .087);
      const start = H * .24;
      const travel = Math.min(H * .49, size * 12);
      const steps = 27;
      const elapsed = (time + 11.7) / 2.8;
      const pass = Math.floor(elapsed / steps);
      const step = elapsed % steps;
      const phase = step % 1;
      const descending = pass % 2 === 0;
      const stride = travel / steps;
      const y = start + stride * (descending ? Math.floor(step) : steps - Math.floor(step));

      // One pad holds position until the other has finished its stroke.
      const lead = smoothStep((phase - .04) / .44);
      const follow = smoothStep((phase - .52) / .44);
      const gap = size * .45;
      return {
        x: W * .83, size, pass, descending,
        top: y - gap + stride * (descending ? follow : -lead),
        bottom: y + gap + stride * (descending ? lead : -follow),
        first: start - gap,
        last: start + travel + gap
      };
    }

    function sampleCleanerLight() {
      const { x, size } = cleanerPose(0);
      const { width, height } = cleanerLight.canvas;
      const scaleX = width / (size * 3.6);
      cleanerLight.setTransform(scaleX, 0, 0, height / H, width / 2 - x * scaleX, 0);
      cleanerLight.imageSmoothingQuality = 'high';
      paintSky(cleanerLight);
      cleanerLight.drawImage(land, 0, 0);
      if (rain) {
        cleanerLight.fillStyle = '#60777326';
        cleanerLight.fillRect(0, 0, W, H);
      }

      // Derive a broad ambient tint once per resize or weather change, without copying scene detail.
      const pixels = cleanerLight.getImageData(0, 0, width, height).data;
      for (let y = 0; y < height; y++) {
        const rgb = [0, 0, 0];
        for (let x = 0; x < width; x++) {
          const index = (y * width + x) * 4;
          rgb[0] += pixels[index];
          rgb[1] += pixels[index + 1];
          rgb[2] += pixels[index + 2];
        }
        cleanerTints[y] = rgb.map(channel => channel / width);
      }
    }

    function paintCleanerPad(y, shade) {
      roundedRect(-.41, y - .27, .82, .61, .20, shade(-15));
      const surface = ctx.createLinearGradient(0, y - .32, 0, y + .28);
      surface.addColorStop(0, shade(12));
      surface.addColorStop(.38, shade(3));
      surface.addColorStop(1, shade(-10));
      roundedRect(-.39, y - .32, .78, .60, .19, surface);
    }

    function paintCleaner({ x, size, top, bottom }) {
      const lastTint = cleanerTints.length - 1;
      const row = (top + bottom) / 2 / H * lastTint;
      const i = Math.floor(row);
      const next = cleanerTints[Math.min(i + 1, lastTint)];
      const shell = [184, 194, 181];
      const rgb = cleanerTints[i].map((channel, c) => {
        const ambient = channel + (next[c] - channel) * (row - i);
        return ambient * .84 + shell[c] * .16;
      });
      const shade = offset => `rgb(${rgb.map(channel => Math.round(channel + offset)).join(',')})`;

      ctx.save();
      ctx.translate(x, top);
      ctx.scale(size, size);
      // The tint follows the light on the glass, but the machine itself is opaque.
      const length = (bottom - top) / size;
      roundedRect(-.07, .25, .14, length - .53, .07, shade(-12));
      paintCleanerPad(0, shade);
      paintCleanerPad(length, shade);
      ctx.restore();
    }

    function paintRain(cleaner) {
      // The wet film gradually returns behind the pads, including at each turnaround.
      const previous = cleanerPose(clock - 9);
      const { x, size, descending } = cleaner;
      const turning = cleaner.pass !== previous.pass;
      const top = Math.min(cleaner.top, previous.top, turning && descending ? cleaner.first : Infinity) - size * .26;
      const bottom = Math.max(cleaner.bottom, previous.bottom, turning && !descending ? cleaner.last : -Infinity) + size * .26;
      const length = bottom - top;
      const center = ((cleaner.top + cleaner.bottom) / 2 - top) / length;
      const width = size * .83;
      const film = '#60777326';

      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.roundRect(x - width / 2, top, width, length, width * .32);
      ctx.fillStyle = film;
      ctx.fill('evenodd');

      const moisture = ctx.createLinearGradient(0, top, 0, bottom);
      moisture.addColorStop(0, film);
      moisture.addColorStop(center, '#60777312');
      moisture.addColorStop(1, film);
      roundedRect(x - width / 2, top, width, length, width * .32, moisture);
      const sheen = ctx.createLinearGradient(0, top, 0, bottom);
      sheen.addColorStop(0, '#e6f5e900');
      sheen.addColorStop(center, '#e6f5e91c');
      sheen.addColorStop(1, '#e6f5e900');
      ctx.lineWidth = Math.max(.6, size * .019);
      ctx.strokeStyle = sheen;
      ctx.stroke();

      ctx.lineWidth = Math.max(1, detail * .0009);
      for (const drop of drops) {
        const dropX = drop.x * W, y = ((drop.y + clock * drop.speed) % 1.15 - .1) * H;
        const tipX = dropX - detail * .003, tipY = y + H * drop.length;
        const along = ((y + tipY) / 2 - top) / length;
        if (along > 0 && along < 1) {
          const clarity = along < center ? along / center : (1 - along) / (1 - center);
          const across = smoothStep((width / 2 - Math.abs(tipX - x)) / (width * .18));
          ctx.globalAlpha = 1 - across * clarity;
        }
        ctx.strokeStyle = `rgba(219,230,216,${drop.opacity})`;
        ctx.beginPath();
        ctx.moveTo(dropX, y);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        ellipse(ctx, tipX, tipY, detail * .0012, detail * .0017, '#d4dfd03d');
        ctx.globalAlpha = 1;
      }
    }

    function paintFloorPlant(x, y, scale) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ellipse(ctx, .12, .12, .59, .105, '#251b173b');
      ellipse(ctx, .04, .12, .37, .063, '#22181566');
      const glaze = ctx.createLinearGradient(-.43, 0, .43, 0);
      glaze.addColorStop(0, '#737b5f');
      glaze.addColorStop(.42, rain ? '#a5a58a' : '#b3ae89');
      glaze.addColorStop(1, rain ? '#8b9276' : '#a6ac7d');
      ctx.beginPath();
      ctx.moveTo(-.42, -.53);
      ctx.lineTo(-.33, .035);
      ctx.quadraticCurveTo(0, .20, .33, .035);
      ctx.lineTo(.42, -.53);
      ctx.closePath();
      ctx.fillStyle = glaze;
      ctx.fill();
      ellipse(ctx, 0, -.53, .43, .115, '#aeb097');
      ellipse(ctx, 0, -.53, .35, .077, '#595944');

      ctx.strokeStyle = '#889372';
      ctx.lineWidth = .021;
      for (const [x, y] of plantLeaves) {
        ctx.beginPath();
        ctx.moveTo(0, -.53);
        ctx.quadraticCurveTo(x * .32, (y - .53) / 2, x, y);
        ctx.stroke();
      }
      for (const [x, y, angle, length, color] of plantLeaves) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ellipse(ctx, 0, 0, length * .44, length, color);
        ctx.restore();
      }
      ctx.restore();
    }

    function paintCoffee() {
      ctx.save();
      ctx.translate(1.34, .026);
      ellipse(ctx, .10, .127, .60, .088, '#3a392849');
      ellipse(ctx, 0, .085, .59, .128, '#b0b09a');
      ellipse(ctx, 0, .073, .47, .092, '#c8c6af');

      ctx.strokeStyle = '#bcbba4';
      ctx.lineWidth = .072;
      ctx.beginPath();
      ctx.ellipse(.375, -.216, .197, .154, -.23, 0, TAU);
      ctx.stroke();

      const glaze = ctx.createLinearGradient(-.39, 0, .39, 0);
      glaze.addColorStop(0, '#b5b7a0');
      glaze.addColorStop(.45, rain ? '#ddd8bd' : '#f1e2b9');
      glaze.addColorStop(1, rain ? '#b5b8a0' : '#c8c3a4');
      ctx.beginPath();
      ctx.moveTo(-.39, -.39);
      ctx.quadraticCurveTo(-.36, .055, 0, .067);
      ctx.quadraticCurveTo(.36, .055, .39, -.39);
      ctx.closePath();
      ctx.fillStyle = glaze;
      ctx.fill();
      ellipse(ctx, 0, -.39, .391, .102, '#ddd8c2');
      ellipse(ctx, 0, -.39, .331, .068, '#645445');

      const steam = ctx.createLinearGradient(0, -.46, 0, -1.11);
      steam.addColorStop(0, '#efe8cd39');
      steam.addColorStop(1, '#efe8cd00');
      ctx.strokeStyle = steam;
      ctx.lineWidth = .018;
      for (let i = 0; i < 2; i++) {
        const phase = clock * .68 + i * 2.2;
        const x = -.104 + i * .186;
        ctx.beginPath();
        ctx.moveTo(x, -.46);
        ctx.bezierCurveTo(x + Math.sin(phase) * .15, -.68, x + Math.cos(phase) * .13, -.88,
          x + Math.sin(phase + 1.2) * .17, -1.11);
        ctx.stroke();
      }
      ctx.restore();
    }

    function paintSideTable() {
      const scale = Math.min(H * .072, W * .127);
      const foot = floorY + (H - floorY) * .82;
      ctx.save();
      ctx.translate(0, foot - scale * .95);
      ctx.scale(scale, scale);

      ellipse(ctx, 1.24, .95, 1.46, .13, '#22181549');
      path(ctx, [[.16, .16], [.31, .16], [.27, .95], [.15, .95]], '#77715d');
      path(ctx, [[2.14, .16], [2.29, .16], [2.36, .95], [2.23, .95]], '#77715d');
      roundedRect(-.3, .16, 2.94, .14, .04, '#807961');
      const oak = ctx.createLinearGradient(0, -.095, 0, .203);
      oak.addColorStop(0, rain ? '#969079' : '#a18f71');
      oak.addColorStop(1, rain ? '#a9a083' : '#bba780');
      ctx.beginPath();
      ctx.moveTo(0, -.095);
      ctx.lineTo(2.26, -.095);
      ctx.quadraticCurveTo(2.35, -.095, 2.40, -.04);
      ctx.lineTo(2.62, .145);
      ctx.quadraticCurveTo(2.69, .203, 2.55, .203);
      ctx.lineTo(0, .203);
      ctx.closePath();
      ctx.fillStyle = oak;
      ctx.fill();
      paintCoffee();
      ctx.restore();
    }

    function paintWalnutFloor() {
      const depth = H - floorY;
      floor.width = W;
      floor.height = depth;
      const tones = rain ? ['#4f4038', '#4b3d35', '#514239', '#544339', '#493c35']
        : ['#5c4739', '#574235', '#614a3b', '#644b3b', '#554035'];
      fc.fillStyle = tones[0];
      fc.fillRect(0, 0, W, depth);
      fc.lineCap = 'round';

      const grain = random(8461);
      const width = Math.max(W * .08, Math.min(W * .22, H * .13));
      const center = W * .5;
      for (let x = center - Math.ceil(W * .8 / width) * width; x < W * 1.3; x += width) {
        const back = center + (x - center) * .70;
        const backWidth = width * .70;
        const tone = Math.floor(grain() * tones.length);
        const joint = .18 + grain() * .66;
        const jointX = back + (x - back) * joint;
        const jointWidth = backWidth + (width - backWidth) * joint;
        const jointY = depth * joint;
        path(fc, [[back, 0], [back + backWidth, 0], [x + width, depth], [x, depth]], tones[tone]);
        path(fc, [[jointX, jointY], [jointX + jointWidth, jointY], [x + width, depth], [x, depth]],
          tones[(tone + 2) % tones.length]);

        for (let i = 0; i < 12; i++) {
          const offset = (.07 + (i + grain()) * .072) * width;
          const front = x + offset;
          const rear = back + offset * .70;
          const start = grain() * .30;
          const length = .62 + grain() * .15;
          const startX = rear + (front - rear) * start;
          const run = (front - rear) * length;
          const bend = (grain() - .5) * width * .12;
          fc.strokeStyle = i % 3 ? '#291c1524' : '#be947225';
          fc.lineWidth = Math.max(.55, depth * (.004 + grain() * .006));
          fc.beginPath();
          fc.moveTo(startX, depth * start);
          fc.bezierCurveTo(startX + run * .32 + bend, depth * (start + length * .32),
            startX + run * .71 - bend * .65, depth * (start + length * .71),
            startX + run, depth * (start + length));
          fc.stroke();
        }

        fc.strokeStyle = '#281e194c';
        fc.lineWidth = Math.max(.65, detail * .001);
        fc.beginPath();
        fc.moveTo(back, 0);
        fc.lineTo(x, depth);
        fc.moveTo(jointX, jointY);
        fc.lineTo(jointX + jointWidth, jointY);
        fc.stroke();
      }

      const light = fc.createLinearGradient(0, 0, W * .6, depth);
      light.addColorStop(0, '#221a1e28');
      light.addColorStop(1, rain ? '#9ba69b10' : '#dfb58919');
      fc.fillStyle = light;
      fc.fillRect(0, 0, W, depth);
      fc.fillStyle = '#29231e76';
      fc.fillRect(0, 0, W, Math.max(1, detail * .0013));
    }

    function paintInterior() {
      const depth = H - floorY;
      ctx.drawImage(floor, 0, floorY);
      const plantX = W * (.57 + .20 * smoothStep((W / H - .62) / .80));
      paintFloorPlant(plantX, floorY + depth * .55, Math.min(H * .093, W * .15));
      paintSideTable();
    }

    function mountain(y, amplitude, color, seed) {
      const r = random(seed);
      const points = [[0, H]];
      for (let x = -.05 * W; x <= W * 1.06; x += W * .032) {
        const shaped = Math.sin(x / W * 7 + seed) * .5 + Math.cos(x / W * 16 + seed) * .23 + (r() - .5) * .46;
        points.push([x, y - shaped * amplitude]);
      }
      points.push([W, H]);
      path(lc, points, color);
    }

    function pine(x, y, height, color) {
      lc.fillStyle = color;
      lc.fillRect(x - height * .017, y - height, height * .034, height);
      for (let j = 0; j < 4; j++) {
        const top = y - height + j * height * .18;
        const half = height * (.13 + j * .035);
        path(lc, [[x, top], [x - half, top + height * .39], [x + half, top + height * .39]], color);
      }
    }

    function paintClouds() {
      const blur = Math.max(1, detail * .005);
      const padding = blur * 3;
      for (const cloud of clouds) {
        const { sprite, size } = cloud;
        const spread = W * size;
        const depth = detail * size;
        sprite.width = Math.ceil(spread * 2.38 + padding * 2);
        sprite.height = Math.ceil(depth * .68 + padding * 2);
        const brush = sprite.getContext('2d');
        brush.globalAlpha = cloud.opacity * (rain ? .65 : 1);
        brush.filter = `blur(${blur}px)`;
        for (let i = 0; i < 5; i++) {
          ellipse(brush, sprite.width / 2 + (i - 2) * spread * .33, sprite.height / 2 - Math.sin(i * .9) * depth * .15,
            spread * .53, depth * .19, rain ? '#d5dbd0' : '#fffcf0');
        }
      }
    }

    function landscape() {
      lc.clearRect(0, 0, W, H);
      mountain(H * .36, H * .17, rain ? '#7d9394' : '#96b8b6', 11);
      mountain(H * .46, H * .19, rain ? '#667e7b' : '#7ea599', 30);
      mountain(H * .55, H * .12, rain ? '#526f67' : '#709875', 56);

      const lake = lc.createLinearGradient(0, horizon, 0, H);
      lake.addColorStop(0, rain ? '#8ca09b' : '#bdd9c5');
      lake.addColorStop(1, rain ? '#638581' : '#80b7a8');
      lc.fillStyle = lake;
      lc.fillRect(0, horizon, W, H - horizon);

      lc.beginPath();
      lc.moveTo(0, horizon - H * .10);
      lc.bezierCurveTo(W * .17, horizon - H * .11, W * .19, horizon + H * .02, W * .29, horizon + H * .09);
      lc.bezierCurveTo(W * .43, horizon + H * .22, W * .24, H * .88, W * .22, H);
      lc.lineTo(0, H);
      lc.closePath();
      lc.fillStyle = rain ? '#34584e' : '#56825c';
      lc.fill();

      lc.beginPath();
      lc.moveTo(W, horizon - H * .12);
      lc.bezierCurveTo(W * .87, horizon - H * .11, W * .83, horizon + H * .02, W * .81, horizon + H * .10);
      lc.bezierCurveTo(W * .79, horizon + H * .19, W * .71, H * .80, W * .85, H);
      lc.lineTo(W, H);
      lc.closePath();
      lc.fillStyle = rain ? '#3c5e50' : '#638c61';
      lc.fill();

      const forest = random(8321);
      for (let i = 0; i < 75; i++) {
        const x = W * (.02 + forest() * .27);
        const y = horizon - H * .055 + x / W * H * .58 + (forest() - .5) * H * .055;
        pine(x, y, detail * (.065 + forest() * .075), rain ? '#2f5348' : '#477153');
      }
      for (let i = 0; i < 57; i++) {
        const x = W * (.79 + forest() * .24);
        const y = horizon - H * .03 + (1 - x / W) * H * .65 + forest() * H * .04;
        pine(x, y, detail * (.05 + forest() * .10), rain ? '#34554b' : '#537c56');
      }

      const islandY = horizon + H * .045;
      ellipse(lc, W * .68, islandY, W * .06, detail * .009, rain ? '#4c6d5a' : '#668467');
      for (let i = 0; i < 9; i++) {
        pine(W * (.645 + i * .007), islandY, detail * (.035 + Math.sin(i * 1.7) * .013), rain ? '#496b57' : '#5a7b5e');
      }

      lc.save();
      lc.beginPath();
      lc.rect(0, horizon, W, H - horizon);
      lc.clip();
      lc.globalAlpha = .06;
      lc.translate(0, horizon * 2);
      lc.scale(1, -1);
      lc.drawImage(land, 0, 0);
      lc.restore();
      sampleCleanerLight();
    }

    function resize() {
      const scale = Math.min(devicePixelRatio || 1, 1.5, 2560 / innerWidth);
      W = Math.max(1, Math.round(innerWidth * scale));
      H = Math.max(1, Math.round(innerHeight * scale));
      horizon = H * .53;
      floorY = Math.floor(H * .875);
      detail = Math.min(H, W * .8);
      for (const layer of [canvas, land]) {
        layer.width = W;
        layer.height = H;
      }
      paintClouds();
      landscape();
      paintWalnutFloor();
      render();
    }

    function paintSunGlints() {
      const depth = floorY - horizon;
      for (let i = 0; i < 28; i++) {
        const distance = (i + .5 + .30 * Math.sin(i * 11.7)) / 28;
        const y = horizon + depth * (.16 + .79 * distance ** 1.35);
        const flicker = .5 + .5 * Math.sin(i * 2.73 + clock * (.28 + distance * .36));
        const spread = W * (.007 + distance * .039);
        const x = W * (.729 - distance * .027) + Math.sin(i * 8.71 + clock * .12) * spread * .60;
        const halfWidth = spread * (.24 + flicker * .40);
        ctx.strokeStyle = `rgba(255,243,190,${.09 + flicker * .38})`;
        ctx.lineWidth = Math.max(.65, detail * (.00065 + distance * .0009));
        ctx.beginPath();
        ctx.moveTo(x - halfWidth, y);
        ctx.quadraticCurveTo(x, y - detail * .0007, x + halfWidth, y);
        ctx.stroke();
      }
    }

    function paintSky(g) {
      const sky = g.createLinearGradient(0, 0, 0, H * .63);
      sky.addColorStop(0, rain ? '#758d91' : '#84bada');
      if (!rain) sky.addColorStop(.53, '#bce0e9');
      sky.addColorStop(1, rain ? '#b5c0b2' : '#f6ebcf');
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);

      if (!rain) {
        const sunX = W * .73, sunY = H * .19, radius = detail * .032;
        const sun = g.createRadialGradient(sunX, sunY, 0, sunX, sunY, detail * .27);
        sun.addColorStop(0, '#fff0b8ec');
        sun.addColorStop(.25, '#fff2c495');
        sun.addColorStop(.63, '#fff0c32e');
        sun.addColorStop(1, '#fff0c300');
        g.fillStyle = sun;
        g.fillRect(0, 0, W, H * .55);
        ellipse(g, sunX, sunY, radius, radius, '#fff8d3');
      }
    }

    function render() {
      frames++;
      paintSky(ctx);
      for (const cloud of clouds) {
        const x = ((cloud.x + clock * cloud.speed) % 1.5 - .2) * W;
        const y = cloud.y * H;
        const { sprite } = cloud;
        ctx.drawImage(sprite, x - sprite.width / 2, y - sprite.height / 2);
      }

      ctx.drawImage(land, 0, 0);
      if (!rain) paintSunGlints();
      ctx.strokeStyle = rain ? '#c8d0bd18' : '#f3edd32c';
      ctx.lineWidth = Math.max(1, detail * .001);
      for (let i = 0; i < 22; i++) {
        const y = horizon + H * (.03 + .40 * (i / 22) ** 1.3);
        const center = W * (.52 + .10 * Math.sin(i * 2.7 + clock * .05));
        const width = W * (.025 + i * .006);
        ctx.beginPath();
        ctx.moveTo(center - width * .5 + Math.sin(clock * .22 + i) * W * .014, y);
        ctx.quadraticCurveTo(center, y + Math.sin(clock * .4 + i) * H * .001, center + width * .5, y);
        ctx.stroke();
      }

      const boatX = W * (.32 + (clock * .0008) % .38), boatY = horizon + H * .06;
      ctx.fillStyle = rain ? '#718b7e' : '#8b9f84';
      ctx.fillRect(boatX - detail * .012, boatY, detail * .028, detail * .003);
      path(ctx, [[boatX, boatY - detail * .025], [boatX, boatY - detail * .003], [boatX + detail * .018, boatY - detail * .003]],
        rain ? '#b9c6b0' : '#e1dcc0');

      if (!rain) {
        ctx.strokeStyle = '#4d6f6163';
        ctx.lineWidth = Math.max(1, detail * .001);
        for (let i = 0; i < 3; i++) {
          const x = ((clock * .008 + i * .025 + .12) % 1.15) * W;
          const y = H * (.24 + .015 * Math.sin(clock * .3 + i));
          const flap = Math.sin(clock * 2 + i) * detail * .002;
          ctx.beginPath();
          ctx.moveTo(x - detail * .008, y + flap);
          ctx.quadraticCurveTo(x - detail * .003, y - detail * .003, x, y);
          ctx.quadraticCurveTo(x + detail * .003, y - detail * .003, x + detail * .008, y + flap);
          ctx.stroke();
        }
      }

      // A faint reflection and slow rain trails put the glass in front of the view.
      const reflection = ctx.createLinearGradient(0, 0, W * .7, H);
      reflection.addColorStop(0, '#f5eccc0e');
      reflection.addColorStop(.32, '#ffffff00');
      reflection.addColorStop(.49, '#fbf6da0a');
      reflection.addColorStop(.64, '#ffffff00');
      ctx.fillStyle = reflection;
      ctx.fillRect(0, 0, W, H);

      const cleaner = cleanerPose(clock);
      if (rain) paintRain(cleaner);
      paintCleaner(cleaner);
      paintInterior();
    }

    function tick(now) {
      requestAnimationFrame(tick);
      if (runtime.paused) {
        last = drawAt = 0;
        return;
      }
      const dt = last ? Math.min(.05, (now - last) / 1000) : 0;
      last = now;
      clock += dt;
      if (now - drawAt < 1000 / 30) return;
      drawAt = now;
      render();
    }

    function toggleWeather() {
      rain = !rain;
      WallpaperI18n.set(weatherButton, rain ? '晴天' : '雨天');
      paintClouds();
      landscape();
      paintWalnutFloor();
      render();
    }

    function togglePause() {
      paused = !paused;
      runtime.setUserPaused(paused);
      WallpaperI18n.set(pauseButton, paused ? '继续' : '暂停');
    }

    weatherButton.addEventListener('click', toggleWeather);
    pauseButton.addEventListener('click', togglePause);
    addEventListener('keydown', event => {
      if (event.repeat) return;
      if (event.code === 'KeyR') toggleWeather();
      if (event.code === 'Space') {
        event.preventDefault();
        togglePause();
      }
      if (event.code === 'KeyF' && runtime.capabilities.fullscreen) {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
      }
    });

    window.windowElsewhere = { getState: () => ({ time: clock, paused, rain, frames, width: W, height: H }) };
    runtime.onStateChange(() => { last = drawAt = 0; });
    document.addEventListener('visibilitychange', () => { last = 0; });
    addEventListener('resize', resize);
    resize();
    requestAnimationFrame(tick);
  }

  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', startScene, { once: true });
  else startScene();
})();
