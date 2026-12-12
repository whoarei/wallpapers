// Shared coordinates for the black-glass console and its touch targets.
window.FlightDeck = (() => {
  'use strict';
  const W = 1672,
    H = 941,
    focal = 870;
  const tau = 2 * Math.PI;
  // Sampled from the leading edge of the satin-metal sill. Its shoulders
  // disappear off screen, leaving a single unbroken aperture.
  const profile = [
    707, 717, 726, 734, 742, 749, 756, 761, 766, 771, 775, 778, 781, 784, 786, 788, 790, 791, 792, 793, 794,
  ];
  const shoulder = profile.map((y, i) => [i * 16, y - 5]);
  const lip = [
    ...shoulder,
    [360, 789],
    [430, 791],
    [680, 790],
    [W - 680, 790],
    [W - 430, 791],
    [W - 360, 789],
    ...shoulder
      .slice()
      .reverse()
      .map(([x, y]) => [W - x, y]),
  ];
  const readout = [245, 810, 1182, 92];
  const hits = {
    lamps: [290, 817, 105, 76],
    throttle: [405, 817, 107, 76],
    radar: [633, 817, 86, 76],
    map: [737, 812, 198, 86],
    jump: [954, 817, 85, 76],
    clock: [1044, 817, 158, 76],
  };

  function setupControls() {
    for (const [id, [x, y, width, height]] of Object.entries(hits)) {
      Object.assign(document.getElementById(id).style, {
        left: x + 'px',
        top: y + 'px',
        width: width + 'px',
        height: height + 'px',
      });
    }
  }

  function layout(w, h) {
    const scaleX = Math.max(w / W, (h / H) * 0.57);
    const scaleY = Math.min((h / H) * 1.1, Math.max((h / H) * 0.72, scaleX));
    const left = (w - W * scaleX) * 0.5,
      top = h - H * scaleY;
    Object.assign(document.getElementById('deck').style, {
      width: W + 'px',
      height: H + 'px',
      left: left + 'px',
      top: top + 'px',
      transformOrigin: '0 0',
      transform: 'scale(' + scaleX + ',' + scaleY + ')',
    });
    for (const [id, [x, , width]] of Object.entries(hits)) {
      const start = left + x * scaleX;
      const end = start + width * scaleX;
      const button = document.getElementById(id);
      button.hidden = Math.min(end, w) - Math.max(start, 0) < 12;
      button.style.left = Math.max(x, -left / scaleX) + 'px';
      button.style.width = Math.max(0, Math.min(end, w) - Math.max(start, 0)) / scaleX + 'px';
    }
    return { scaleX, scaleY, left, top };
  }

  function geometry() {
    const xyz = [],
      projector = [],
      indices = [];
    const rows = 16;
    for (let i = 0; i < lip.length; i++) {
      const [x, edge] = lip[i];
      for (let j = 0; j <= rows; j++) {
        const y = edge + ((H - edge) * j) / rows;
        // The glass slopes towards the pilot and wraps around on either side.
        const d = 1.24 - 0.23 * ((x - W / 2) / (W / 2)) ** 2 - 0.00215 * Math.max(0, y - 804);
        xyz.push(((x - W / 2) * d) / focal, ((H / 2 - y) * d) / focal, -d);
        projector.push(x * d, y * d, d);
        if (i && j) {
          const v = i * (rows + 1) + j,
            k = v - rows - 1;
          indices.push(k - 1, k, v, k - 1, v, v - 1);
        }
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    mesh.setAttribute('projector', new THREE.Float32BufferAttribute(projector, 3));
    mesh.setIndex(indices);
    return mesh;
  }

  function instruments() {
    const canvas = document.createElement('canvas');
    const [x, y, w, h] = readout;
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(2, 0, 0, 2, -2 * x, -2 * y);
    ctx.lineCap = 'round';
    function line(color, width, ...xy) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1]);
      ctx.stroke();
    }
    function ring(x, y, rx, ry, angle, a, b, color, width = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, angle, a, b);
      ctx.stroke();
    }
    function dot(x, y, r, light) {
      ctx.save();
      ctx.fillStyle = ctx.shadowColor = light;
      ctx.shadowBlur = 11;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, tau);
      ctx.fill();
      ctx.restore();
    }
    function text(label, x, y, size, spacing, color) {
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.font = '400 ' + size + 'px "Helvetica Neue",Arial,sans-serif';
      let pen = x - (label.length - 1) * spacing * 0.5;
      for (const glyph of label) {
        ctx.fillText(glyph, pen, y);
        pen += spacing;
      }
    }

    function update(s) {
      ctx.clearRect(x, y, w, h);
      const { time, travel, scan, signal, sector, clock, distance, local, speed, proximity } = s;
      if (s.lamps === 0 && proximity < 0.005) return;
      const luminance = Math.max(0.74 * proximity, s.lamps ** 0.65);
      const hi = '#c1e3f1',
        ice = '#85c4d9',
        lo = '#5b8c9d';
      ctx.save();
      ctx.globalAlpha = luminance;
      // Three permanent readings, set in a single recessed plane.
      ctx.save();
      ctx.translate(836, 855);
      const course = (s.elapsed / s.duration) * tau - Math.PI / 2;
      const tilt = -0.26 + 0.07 * Math.sin(travel * 0.043);
      ring(0, 0, 25, 25, 0, 0, tau, '#528699', 0.85);
      ring(0, 0, 25, 25, 0, course - 0.94, course, hi, 1.45);
      dot(25 * Math.cos(course), 25 * Math.sin(course), 1.7, hi);
      ctx.rotate(tilt);
      ring(0, 0, 51, 7, 0, 0, tau, '#729ead', 0.9);
      const phase = travel * 0.12 + 0.5;
      dot(Math.cos(phase) * 51, Math.sin(phase) * 7, 1.95, hi);
      dot(0, 0, 2.3, hi);
      ctx.restore();
      for (const side of [-1, 1]) {
        line('#375462', 0.8, 836 + side * 65, 855, 836 + side * 180, 855);
        for (let n = 0; n < 9; n++) {
          const u = 836 + side * (74 + n * 8),
            size = n % 4 === 0 ? 3.5 : 1.6;
          line(lo, 0.85, u, 855 - size, u, 855 + size);
        }
      }

      text(signal, 569, 861, 17, 18, hi);
      text(
        local ? clock.slice(0, 5) : Math.floor(distance).toString() + ' KM',
        1103,
        861,
        local ? 19 : 14,
        local ? 15 : 11,
        hi
      );
      ctx.globalAlpha = luminance * proximity;
      // Auxiliary symbols illuminate only when the pilot reaches for the display.
      text('0' + (sector + 1), 569, 839, 10, 8, ice);
      text(local ? 'LOCAL' : 'TRIP', 1103, 839, 10, 9, ice);
      text(speed + '×', 459, 861, 16, 12, ice);
      ring(344, 855, 7, 7, 0, 0, tau, ice, 1.5);
      for (let i = 0; i < 8; i++) {
        const c = Math.cos((i * tau) / 8),
          d = Math.sin((i * tau) / 8);
        line(ice, 1.2, 344 + c * 12, 855 + d * 12, 344 + c * 15, 855 + d * 15);
      }
      for (let i = 0; i < 2; i++) {
        const u = 990 + i * 10;
        line(ice, 1.6, u, 846, u + 8, 855, u, 864);
      }
      ctx.globalAlpha = luminance * Math.max(proximity, scan);
      ring(676, 855, 14, 14, 0, 0, tau, ice, 1.15);
      ring(676, 855, 7, 7, 0, 0, tau, lo);
      const a = time * 0.5;
      line(hi, 1.25, 676, 855, 676 + Math.cos(a) * 14, 855 + Math.sin(a) * 14);
      dot(670, 850, 1.5, ice);
      if (scan > 0) ring(676, 855, 14 + (1 - scan) * 24, 14 + (1 - scan) * 24, 0, 0, tau, ice);
      ctx.restore();
    }
    return { canvas, update };
  }
  return { W, H, focal, geometry, lip, readout, instruments, layout, setupControls };
})();
