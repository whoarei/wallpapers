// The distant vistas are projected onto a celestial sphere. In front of it
// the debris, dust and jump trails move in camera space at independent depths.
window.Starfield = (() => {
  'use strict';
  const { W, H, focal } = FlightDeck;
  const TAU = Math.PI * 2;
  function randomStream(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  const skyVS = `
    varying vec3 ray;
    void main(){
      ray = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
    }`;
  const skyFS = `
    uniform sampler2D vista, starlight;
    uniform bool drift;
    uniform float t, travel, warp, scan, aperture, meteor;
    uniform vec2 light, offset;
    uniform int id;
    varying vec3 ray;
    const vec2 aspect = vec2(1.777,1.0);
    vec3 tunnel(vec2 p){
      float radius=length(p);
      float theta=atan(p.y,p.x);
      float depth=1./max(.09,radius);
      float ripples=.52+.25*sin(depth*1.3+t*2.1+3.*sin(3.*theta));
      float fold=cos(theta*4.+.25*sin(t*.34)+sin(theta*5.+radius*.2));
      vec3 c=vec3(.004,.012,.029)+vec3(.040,.104,.176)*ripples*(fold*.5+.5)*exp(-radius*1.9);
      c+=vec3(.29,.53,.7)*exp(-24.*radius)+vec3(.98)*exp(-155.*radius);
      return c;
    }
    float silhouette(vec2 uv){
      if(id==1)return smoothstep(.172,.18,length((uv-vec2(.679,.447))*aspect));
      if(id==0)return 1.-smoothstep(.441,.455,uv.y-.248*uv.x-.74*uv.x*uv.x);
      if(id==3)return smoothstep(.088,.094,length((uv-vec2(.721,.365))*aspect));
      if(id==4)return smoothstep(.084,.11,length((uv-vec2(.369,.514))*aspect));
      return id==2?.19:1.;
    }
    void main(){
      vec2 slope=vec2(ray.x,-ray.y)/-ray.z;
      vec2 uv=vec2(.5)+slope*vec2(.520335,.924548)*aperture+offset;
      vec2 p=(uv-light)*aspect;
      float r=length(p);
      vec3 c=texture2D(vista,vec2(uv.x,1.-uv.y)).rgb;
      // Protect the night side of each planet, letting faint stars emerge
      // during the dark interval between two approaches.
      vec2 starsUV=vec2(.5)+slope*vec2(.45,-.81);
      vec3 stars=texture2D(starlight,starsUV).rgb;
      vec3 floorLight=vec3(.002,.005,.012)*smoothstep(.002,.27,length(slope));
      float milk=silhouette(uv);
      c+=floorLight*milk;
      if(id==4) {
        float phase=atan(p.y,p.x);
        float sparks=.9+.09*sin(phase*3.-travel*.45+r*60.)+.04*cos(7.*phase-travel*.9);
        c*=mix(1.,sparks,smoothstep(.06,.42,c.r));
      } else if(id==1) {
        // Long, slanting edges receive the most grazing light.
        vec2 d=(uv-vec2(.679,.447))*aspect;
        float line=d.y+d.x*.23;
        float rim=exp(-abs(length(d)-.175)*82.);
        float edge=exp(-abs(line)*16.)*smoothstep(.14,.25,length(d));
        c+=c*(1.-c)*(1.12+.66*edge)*(1.-smoothstep(.42,1.,c));
        c+=vec3(.034,.080,.125)*rim*max(0.,dot(normalize(d),vec2(-.733,-.68)));
        c+=vec3(.12,.30,.45)*exp(-length(d+vec2(.12,.124))*26.);
        c+=vec3(.02,.045,.08)*exp(-length(d+vec2(.12,.124))*6.)*milk;
      } else {
        c+=c*(1.-c)*(id==0?.77:id==2?.09:.32);
      }
      if(id!=4) {
        float flux=.90+.11*sin(t*.32);
        vec3 hue=id==1 ? vec3(1.,.85,.71) : vec3(.67,.79,1.);
        c+=hue*flux*(.077*exp(-32.*r)+.16*exp(-165.*r)+.5*exp(-570.*r));
      }
      if(meteor>0. && meteor<2.) {
        // Thin cyan ionisation trails moving on the celestial sphere.
        float side=(id==0 || id==6) ? 1. : -1.;
        for(int i=0;i<3;i++) {
          float j=float(i), phase=meteor-.37*j;
          if(phase<0. || phase>1.)continue;
          vec2 course=vec2(side*.37,.17);
          vec2 d=slope-vec2(side*(.14+j*.067),-.393+j*.031)-course*phase;
          vec2 axis=normalize(course);
          float end=dot(axis,d);
          float width=abs(dot(vec2(-axis.y,axis.x),d));
          float trail=exp(-abs(end)*17.-width*1200.)*step(end,0.);
          float head=exp(-length(d)*340.);
          c+=vec3(.63,.87,1.)*(trail+head)*sin(phase*3.14159265);
        }
      }
      if(warp>.001){
        float a=smoothstep(0.,.998,warp);
        vec3 dark=drift?floorLight:tunnel(slope-vec2(.0,-.047));
        c=mix(c,dark,a);
        milk=mix(milk,drift?1.:.18,a);
      }
      c+=stars*milk;
      if(scan>0.) {
        float wave=abs(length(slope-vec2(0.,-.06))-1.24*(1.-scan));
        c+=vec3(.12,.8,.94)*scan*(.65*exp(-500.*wave)+.11*exp(-36.*wave));
      }
      gl_FragColor=vec4(c,1.);
    }`;

  const hullVS = `
    attribute vec3 projector;
    varying vec3 proj;
    void main(){
      proj=projector;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`;
  const hullFS = `
    uniform sampler2D hull, panel;
    uniform vec3 ambient;
    uniform float lamps, t, warp, scan;
    uniform vec4 lcd;
    varying vec3 proj;
    float glow(vec2 d,vec2 k){return exp(-length(d/k));}
    void main(){
      vec2 px=proj.xy/proj.z;
      vec2 uv=px/vec2(1672.,941.);
      vec3 c=texture2D(hull,vec2(uv.x,1.-uv.y)).rgb;
      vec3 tint=mix(ambient,vec3(.62,.89,1.07),warp);
      float power=.19+.68*lamps;
      c*=tint*power;
      vec2 coord=(px-lcd.xy)/lcd.zw;
      if(min(coord.x,coord.y)>0. && max(coord.x,coord.y)<1.){
        vec4 g=texture2D(panel,vec2(coord.x,1.-coord.y));
        c=mix(c,g.rgb,g.a*.84);
      }
      c+=vec3(.024,.05,.075)*glow(px-vec2(836.,856.),vec2(136.,34.))*lamps;
      c+=glow(px-vec2(676.,855.),vec2(65.,42.))*vec3(.02,.12,.17)*scan;
      c+=vec3(.024,.066,.095)*warp*(.1+c.b);
      gl_FragColor=vec4(c,1.);
    }`;

  const stoneVS = `
    varying vec3 n, eye, local;
    varying float depth, salt;
    void main(){
      vec4 world=instanceMatrix*vec4(position,1.);
      vec4 view=modelViewMatrix*world;
      depth=-view.z;
      eye=-view.xyz;
      local=position;
      n=normalMatrix*mat3(instanceMatrix)*normal;
      salt=float(gl_InstanceID);
      gl_Position=projectionMatrix*view;
    }`;
  const stoneFS = `
    uniform float warp;
    uniform bool ice;
    uniform sampler2D skyTex;
    varying vec3 n,eye,local;
    varying float depth,salt;
    float grain(vec3 p){
      p=fract(p*.1031);
      p+=dot(p,p.zyx+31.32);
      return fract((p.x+p.y)*p.z);
    }
    float noise(vec3 p){
      vec3 cell=floor(p);
      vec3 f=fract(p); f=f*f*(3.-2.*f);
      vec2 d=vec2(1.,0.);
      return mix(
        mix(mix(grain(cell),grain(cell+d.xyy),f.x),mix(grain(cell+d.yxy),grain(cell+d.xxy),f.x),f.y),
        mix(mix(grain(cell+d.yyx),grain(cell+d.xyx),f.x),mix(grain(cell+d.yxx),grain(cell+d.xxx),f.x),f.y),
        f.z);
    }
    void main(){
      vec3 v=normalize(eye);
      float chip=noise(local*14.+salt)*.6+noise(local*39.)*.4;
      vec3 N=normalize(normalize(n)+(.12+.27*chip)*local);
      vec3 L=ice? normalize(vec3(.32,.31,-.69)) : normalize(vec3(-.9,.14,-.35));
      float lit=dot(N,L);
      float rim=pow(1.-max(0.,dot(N,v)),3.);
      float glitter=pow(max(0.,dot(N,normalize(v+L))),18.);
      vec3 c;
      if(ice){
        // Refract the incident starlight through a rough ice facet (IOR 1.31).
        vec3 refraction=refract(-v,N,.763);
        vec2 st=vec2(.5)+vec2(.52,.925)*refraction.xy/max(.2,-refraction.z);
        vec3 through=texture2D(skyTex,clamp(st,vec2(.02),vec2(.98))).rgb;
        vec3 frost=mix(vec3(.12,.2,.28),vec3(.68,.80,.9),chip);
        c=mix(through,frost,.44)+vec3(.35,.40,.57)*rim;
        c+=vec3(1.,.63,.3)*max(0.,lit)*(.28+chip*.84);
        c+=vec3(1.,.79,.51)*(glitter*1.8+smoothstep(.645,.90,chip)*(.7+rim));
        c+=vec3(.17,.19,.22)*(1.-smoothstep(.015,.06,abs(chip-.45)))*rim;
      } else {
        c=vec3(.05,.065,.09)*(.54+chip);
        c+=vec3(.92,.84,.74)*max(0.,lit+chip*.34-.18)*(.22+chip*.83);
        c+=vec3(.25,.35,.44)*rim*.39;
      }
      float alpha=smoothstep(2.,9.,depth)*(1.-smoothstep(58.,97.,depth))*(1.-warp);
      gl_FragColor=vec4(c*vec3(.49,.58,.69),alpha*(ice?.47:.97));
    }`;

  function rocks(ice, count, texture) {
    const rand = randomStream(ice ? 766 : 330);
    const g = new THREE.IcosahedronGeometry(1, ice ? 2 : 4);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const s =
        1 +
        0.11 * Math.sin(x * 9 + y * 4 - z * 2) +
        0.08 * Math.cos(y * 13 + x * 5 + z * 6) +
        0.095 * Math.sin(z * 5 - x * 3);
      pos.setXYZ(i, x * s, y * s, z * s);
    }
    g.computeVertexNormals();
    const material = new THREE.ShaderMaterial({
      vertexShader: stoneVS,
      fragmentShader: stoneFS,
      uniforms: { ice: { value: ice }, warp: { value: 0 }, skyTex: { value: texture } },
      transparent: true,
    });
    const mesh = new THREE.InstancedMesh(g, material, count);
    mesh.frustumCulled = false;
    const m = new THREE.Matrix4(),
      p = new THREE.Vector3(),
      rot = new THREE.Quaternion(),
      euler = new THREE.Euler();
    const items = Array.from({ length: count }, (_, i) => {
      const r = ice ? 0.028 + rand() ** 6 * 0.245 : 0.07 + rand() ** 3 * 0.69;
      const x =
        (ice ? (rand() < 0.93 ? -1 : 1) : rand() < 0.5 ? 1 : -1) * (ice ? 2 + rand() * 48 : 4 + rand() * 51);
      const y = ice ? -2.1 - rand() * 2.45 : (rand() - 0.5) * 23 + x * 0.18;
      return {
        x,
        y,
        z: rand() * 95,
        j: i * 35,
        s: new THREE.Vector3(r * (0.72 + rand() * 0.5), r * (0.6 + 0.7 * rand()), r),
      };
    });
    for (const el of items) {
      if (ice) {
        el.y -= 3.2;
        el.s.multiplyScalar(0.28);
      }
    }
    function update(s) {
      mesh.visible = s.sector === (ice ? 1 : 3) && s.warp < 0.999;
      if (!mesh.visible) return;
      material.uniforms.warp.value = s.warp;
      const advance = (s.travel * (ice ? 1.52 : 1.73)) % 95;
      for (let i = 0; i < items.length; i++) {
        const el = items[i];
        const d = 2 + ((el.z + 95 - advance) % 95);
        p.set(el.x + d * (ice ? 0.136 : 0), el.y - (ice ? 0.024 : -0.045) * d, -d);
        const spin = el.j + s.travel * (0.11 + (i % 5) * 0.025);
        rot.setFromEuler(euler.set(spin, spin * 0.53, spin * 0.33));
        mesh.setMatrixAt(i, m.compose(p, rot, el.s));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    return { mesh, update };
  }

  const streamVS = `
    attribute float seed;
    attribute float end;
    uniform float travel, t, warp, pixel;
    uniform bool streak;
    uniform int id;
    varying vec4 tint;
    void main() {
      vec3 p=position;
      float range=streak ? 38. : 87.;
      float z=mod(p.z - (streak ? t*13. : travel*1.61),range) + .6;
      p.z=-z;
      float fade=smoothstep(.62,3.,z) * (1.-smoothstep(.68*range,range,z));
      float sparkle=pow(.5+.5*sin(seed*1987.+t*(.65+seed*2.)),6.);
      if (streak) {
        p.z-=end*(.32+seed*2.43)*warp;
        p.y-=p.z*.05;
        tint=vec4(mix(vec3(.16,.32,.52),vec3(.68,.87,.94),seed*seed),warp*fade*(1.-.91*end)*(.14+seed*.44));
      } else {
        if(id==1){
          p.x+=z*.135;
          if(p.x>.29*z && seed<.9) fade*=.15;
          p.y-=.074*z;
        }
        float ice=id==1 && seed<.85 ? 1. : 0.;
        tint=vec4(mix(vec3(.74,.91,1.),vec3(.65,.84,.93),ice),
          (1.-warp)*fade*(.115 + .042*ice + .31*sparkle));
      }
      vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp((.78+seed*1.5+sparkle)*pixel*21./z,1.,4.6);
    }`;
  const streamFS = `
    varying vec4 tint;
    uniform bool streak;
    void main(){
      if (streak) {
        gl_FragColor=tint;
      } else {
        float d=length(gl_PointCoord-vec2(.5));
        gl_FragColor=vec4(tint.rgb,tint.a*(1.-smoothstep(.0,.5,d)));
      }
    }`;
  function stream(streak, ring = false) {
    const g = new THREE.BufferGeometry();
    const rng = randomStream(streak ? 449 : 800);
    const xyz = [],
      seeds = [],
      ends = [];
    const count = streak ? 1250 : ring ? 175 : 365;
    for (let i = 0; i < count; i++) {
      const r = 1.3 + 24 * rng(),
        angle = TAU * rng();
      const x = streak ? r * Math.cos(angle) : (rng() - 0.5) * 78;
      const y = streak ? r * Math.sin(angle) : ring ? -2.1 - rng() * 2.4 : (rng() - 0.5) * 38;
      const z = rng() * (streak ? 38 : 87);
      const s = rng();
      for (let j = 0; j < (streak ? 2 : 1); j++) {
        xyz.push(x, y, z);
        seeds.push(s);
        ends.push(j);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
    g.setAttribute('end', new THREE.Float32BufferAttribute(ends, 1));
    const uniforms = {
      streak: { value: streak },
      t: { value: 0 },
      travel: { value: 0 },
      pixel: { value: 1 },
      warp: { value: 0 },
      id: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader: streamVS,
      fragmentShader: streamFS,
      uniforms,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = streak ? new THREE.LineSegments(g, material) : new THREE.Points(g, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    function update(s, h) {
      mesh.visible = streak ? !s.drift && s.warp > 0.001 : (!ring || s.sector === 1) && s.warp < 0.999;
      uniforms.t.value = s.time;
      uniforms.travel.value = s.travel;
      uniforms.warp.value = s.warp;
      uniforms.pixel.value = h / H;
      uniforms.id.value = s.sector;
    }
    return { update, mesh };
  }

  // A deterministic, directionally mapped atlas of distant pin lights.
  // The nearer, faster dust is drawn separately with perspective parallax.
  function starAtlas() {
    const stars = document.createElement('canvas');
    stars.width = 2560;
    stars.height = 1440;
    const ctx = stars.getContext('2d'),
      rng = randomStream(71290);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, stars.width, stars.height);
    for (let i = 0; i < 2600; i++) {
      const x = rng() * stars.width;
      const band = i > 1480;
      const y = band ? 1260 - 0.77 * x + (rng() + rng() + rng() - 1.5) * 310 : rng() * stars.height;
      const power = band ? 0.08 + 0.16 * rng() : 0.15 + 0.8 * rng() ** 6;
      ctx.globalAlpha = power;
      ctx.fillStyle = rng() < 0.08 ? '#ffebd5' : '#cce2f4';
      const size = 0.29 + 0.87 * power;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, 2 * Math.PI);
      ctx.fill();
      if (power > 0.846) {
        const halo = ctx.createRadialGradient(x, y, 0, x, y, 3.5 + 4.8 * Math.sin(x) ** 2);
        halo.addColorStop(0, '#aad8ff71');
        halo.addColorStop(0.22, '#91bcff1f');
        halo.addColorStop(1, '#7dbaff00');
        ctx.fillStyle = halo;
        ctx.fillRect(x - 10, y - 10, 20, 20);
      }
    }
    return stars;
  }

  function flightCamera(THREECamera, w, h) {
    const factor = Math.max(w / W, h / H);
    THREECamera.aspect = w / h;
    THREECamera.fov = (2 * Math.atan(h / (2 * factor * focal)) * 180) / Math.PI;
    THREECamera.updateProjectionMatrix();
  }
  function webgl(canvas, gl, images, vistas) {
    const engine = new THREE.WebGLRenderer({ canvas, context: gl, alpha: false, antialias: true });
    engine.autoClear = false;
    const exterior = new THREE.Scene(),
      cabin = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 990);
    const pilot = new THREE.PerspectiveCamera(50, 1, 0.05, 12);
    const texture = (source) => {
      const t = new THREE.Texture(source);
      t.needsUpdate = true;
      return t;
    };
    const collection = images.slice(0, 7).map((source) => (source ? texture(source) : null));
    const sphere = new THREE.SphereGeometry(500, 36, 18);
    const sun = { value: new THREE.Vector2() };
    const sky = {
      vista: { value: collection[1] },
      drift: { value: false },
      starlight: { value: texture(starAtlas()) },
      id: { value: 1 },
      travel: { value: 0 },
      t: { value: 0 },
      meteor: { value: -1 },
      warp: { value: 0 },
      light: sun,
      scan: { value: 0 },
      aperture: { value: 1 },
      offset: { value: new THREE.Vector2() },
    };
    const background = new THREE.Mesh(
      sphere,
      new THREE.ShaderMaterial({
        vertexShader: skyVS,
        fragmentShader: skyFS,
        uniforms: sky,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      })
    );
    background.renderOrder = -10;
    exterior.add(background);
    const groups = [
      rocks(true, 33, collection[1]),
      rocks(false, 72, collection[3]),
      stream(false),
      stream(false, true),
      stream(true),
    ];
    for (const group of groups) exterior.add(group.mesh);
    const panel = FlightDeck.instruments();
    const display = new THREE.CanvasTexture(panel.canvas);
    display.minFilter = THREE.LinearFilter;
    display.generateMipmaps = false;
    const material = {
      hull: { value: texture(images[7]) },
      panel: { value: display },
      lcd: { value: FlightDeck.readout },
      ambient: { value: new THREE.Vector3() },
      lamps: { value: 1 },
      warp: { value: 0 },
      scan: { value: 0 },
      t: { value: 0 },
    };
    const shell = new THREE.Mesh(
      FlightDeck.geometry(),
      new THREE.ShaderMaterial({
        vertexShader: hullVS,
        fragmentShader: hullFS,
        uniforms: material,
        side: THREE.DoubleSide,
      })
    );
    cabin.add(shell);
    let lastPanel = -1,
      lastSector = -1,
      portrait = 0;
    function resize(w, h, pixels) {
      const frame = FlightDeck.layout(w, h);
      engine.setPixelRatio(pixels);
      engine.setSize(w, h, false);
      flightCamera(camera, w, h);
      portrait = Math.max(0, 1 - ((w / h) * H) / W);
      // Off-axis frustum keeps the entire bottom edge on the screen at any aspect ratio.
      pilot.setViewOffset(
        W,
        H,
        -frame.left / frame.scaleX,
        -frame.top / frame.scaleY,
        w / frame.scaleX,
        h / frame.scaleY
      );
      pilot.fov = (2 * Math.atan(H / (2 * focal)) * 180) / Math.PI;
      pilot.updateProjectionMatrix();
      lastPanel = -1;
    }
    function render(s) {
      const { time: t, travel, sector, warp, lookX, lookY, scan, lamps } = s;
      const settings = vistas[sector];
      const pitch = 0.007 * Math.sin(travel * 0.105) + 0.0016 * Math.sin(t * 0.54);
      const yaw = 0.024 * Math.sin(travel * 0.085) + 0.002 * Math.sin(t * 0.31);
      const roll = 0.012 * Math.sin(travel * 0.091) + 0.001 * Math.sin(t * 0.18);
      camera.rotation.set(pitch - 0.013 * lookY, -yaw - 0.024 * lookX, roll - 0.003 * lookX, 'YXZ');
      sky.id.value = sector;
      sky.meteor.value = s.meteor;
      sky.vista.value = collection[sector] || collection[1];
      sky.t.value = material.t.value = t;
      sky.travel.value = travel;
      sky.drift.value = s.drift;
      sky.warp.value = warp;
      material.warp.value = s.drift ? 0 : warp;
      sky.scan.value = material.scan.value = scan;
      sky.aperture.value = 0.937 - 0.023 * Math.sin(travel * 0.09) - warp * 0.043;
      sky.offset.value.set(
        portrait * settings.focus,
        sector === 4 || sector === 6 ? 0.057 : sector === 0 ? 0.04 : 0
      );
      sun.value.set(...settings.sun);
      material.lamps.value = lamps;
      material.ambient.value.set(...settings.lighting).multiplyScalar(0.986 + 0.035 * Math.sin(t * 0.63));
      for (const group of groups) group.update(s, canvas.height);
      pilot.position.set(
        0.011 * lookX + 0.0019 * Math.sin(t * 0.31),
        -0.007 * lookY + 0.002 * Math.sin(t * 0.38),
        -0.012
      );
      pilot.rotation.set(0.002 * lookY, -0.003 * lookX, 0.002 * Math.sin(t * 0.42 + 2.6));
      if (t - lastPanel >= 1 / 20 || lastPanel < 0 || lastSector !== sector || s.refresh) {
        panel.update(s);
        display.needsUpdate = true;
        lastPanel = t;
        lastSector = sector;
      }
      engine.clear();
      engine.render(exterior, camera);
      engine.clearDepth();
      engine.render(cabin, pilot);
    }
    return { resize, render, type: 'webgl2' };
  }

  // File URLs with separate PNGs can taint WebGL textures. The packaged,
  // self-contained HTML has no such restriction. This path also covers older GPUs.
  function canvasView(canvas, images, vistas) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const panel = FlightDeck.instruments();
    const rng = randomStream(716);
    const fragments = Array.from({ length: 1250 }, () => ({
      x: (rng() - 0.5) * 64,
      y: (rng() - 0.5) * 36,
      z: rng() * 76,
      r: rng(),
      a: rng() * TAU,
    }));
    const frame = new Path2D();
    frame.moveTo(...FlightDeck.lip[0]);
    for (const point of FlightDeck.lip) frame.lineTo(...point);
    frame.lineTo(W, H);
    frame.lineTo(0, H);
    frame.closePath();
    const stars = starAtlas();
    // Match the silhouettes in the sky shader for the software renderer.
    const masks = new Map();
    for (const [sector, cx, cy, radius] of [
      [1, 0.679, 0.447, 0.178],
      [3, 0.721, 0.365, 0.094],
      [4, 0.369, 0.514, 0.1],
    ]) {
      const p = new Path2D();
      p.rect(0, 0, W, H);
      p.moveTo(cx * W + radius * H, cy * H);
      p.arc(cx * W, cy * H, radius * H, 0, TAU);
      masks.set(sector, p);
    }
    const limb = new Path2D();
    limb.moveTo(0, 0);
    limb.lineTo(0, 0.444 * H);
    limb.quadraticCurveTo(0.5 * W, 0.568 * H, W, 1.432 * H);
    limb.lineTo(W, 0);
    limb.closePath();
    masks.set(0, limb);
    let view, w, h;
    function resize(width, height, px) {
      view = FlightDeck.layout(width, height);
      w = width;
      h = height;
      canvas.width = Math.round(w * px);
      canvas.height = Math.round(h * px);
      ctx.setTransform(px, 0, 0, px, 0, 0);
    }
    function render(s) {
      const { sector, warp, time, travel, lamps, lookX, lookY } = s;
      const ratio = Math.max(w / W, h / H);
      const zoom = ratio * 1.067;
      const panX =
        -16 * Math.sin(travel * 0.087) -
        20 * lookX -
        vistas[sector].focus * W * Math.max(0, 1 - ((w / h) * H) / W);
      const panY = 5 * Math.sin(travel * 0.11) - 12 * lookY - (sector === 4 ? 48 : 0);
      ctx.fillStyle = '#020810';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(zoom, zoom);
      ctx.rotate(0.012 * Math.sin(travel * 0.091));
      if (warp < 1) {
        ctx.globalAlpha = 1 - warp;
        ctx.drawImage(images[sector] || images[1], -W / 2 + panX, -H / 2 + panY, W, H);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sx = -W / 2 - 16 * Math.sin(travel * 0.087) - 20 * lookX;
      const sy = -H / 2 + 5 * Math.sin(travel * 0.11) - 12 * lookY;
      if (warp > 0) {
        ctx.globalAlpha = 0.55 * warp;
        ctx.drawImage(stars, sx, sy, W, H);
      }
      if (warp < 1) {
        if (masks.has(sector)) {
          ctx.translate(-W / 2 + panX, -H / 2 + panY);
          ctx.clip(masks.get(sector), 'evenodd');
          ctx.translate(W / 2 - panX, H / 2 - panY);
        }
        ctx.globalAlpha = (sector === 2 ? 0.12 : 0.55) * (1 - warp);
        ctx.drawImage(stars, sx, sy, W, H);
      }
      ctx.restore();
      if (warp > 0 && !s.drift) {
        const gw = ctx.createRadialGradient(0, -60, 0, 0, -60, 820);
        gw.addColorStop(0, '#fff');
        gw.addColorStop(0.04, '#1d3750');
        gw.addColorStop(0.22, '#071627');
        gw.addColorStop(1, '#03071e');
        ctx.fillStyle = gw;
        ctx.globalAlpha = warp;
        ctx.fillRect(-W, -H, W * 2, H * 2);
      }
      const jump = !s.drift && warp > 0.45,
        ice = sector === 1 && !jump;
      const count = jump ? fragments.length : ice ? 390 : 290;
      for (let i = 0; i < count; i++) {
        const e = fragments[i];
        const z = 1 + ((e.z + 76 - ((jump ? time * 25 : travel * 2.6) % 76)) % 76);
        const q = focal / z;
        const x = e.x * q + (ice ? 130 : 0),
          y = (ice ? 2 + e.r * 2.8 : e.y) * q + (ice ? 22 : -60);
        if (Math.abs(x) > 858 || Math.abs(y) > 500) continue;
        const size = (ice ? 0.011 : sector === 3 ? 0.145 : 0.008) * q * e.r ** 5 + 0.68;
        ctx.globalAlpha =
          Math.min(1, (77 - z) / 21, z / 5) * (0.28 + 0.2 * Math.sin(time * 0.8 + e.a)) * (jump ? 1 : 1 - warp);
        if (jump) {
          ctx.strokeStyle = '#9de6ff';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x * 1.13, y * 1.13);
          ctx.stroke();
        } else if (size > 3) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(e.a + travel * 0.16);
          ctx.beginPath();
          ctx.moveTo(0, -size);
          ctx.lineTo(size * 0.9, -size * 0.4);
          ctx.lineTo(size * 0.5, size * 0.8);
          ctx.lineTo(-size * 0.9, size * 0.5);
          ctx.lineTo(-size, -size * 0.6);
          ctx.closePath();
          ctx.fillStyle = ice ? '#a4c5e1' : '#212837';
          ctx.fill();
          ctx.strokeStyle = '#ffe5bb';
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.fillStyle = '#b4d6ed';
          ctx.fillRect(x, y, size, size);
        }
      }
      if (s.meteor > 0) {
        const sign = sector === 0 || sector === 6 ? 1 : -1;
        for (let i = 0; i < 3; i++) {
          const t = s.meteor - 0.37 * i;
          if (t < 0 || t > 1) continue;
          const x = sign * focal * (0.14 + i * 0.067 + t * 0.37),
            y = focal * (-0.393 + 0.031 * i + 0.17 * t);
          const g = ctx.createLinearGradient(x, y, x - sign * 71, y - 33);
          g.addColorStop(0, '#c2f7ff');
          g.addColorStop(1, 'transparent');
          ctx.strokeStyle = g;
          ctx.globalAlpha = Math.sin(t * Math.PI);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - sign * 71, y - 33);
          ctx.stroke();
        }
      }
      if (s.scan > 0) {
        ctx.globalAlpha = s.scan;
        ctx.strokeStyle = '#99f7ff';
        ctx.beginPath();
        ctx.arc(0, 0, 1160 * (1 - s.scan), 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
      ctx.save();
      ctx.translate(view.left, view.top);
      ctx.scale(view.scaleX, view.scaleY);
      ctx.translate(-7 - 4 * lookX, -6 - 4 * lookY);
      ctx.scale(1.01, 1.012);
      ctx.clip(frame);
      ctx.drawImage(images[7], 0, 0);
      ctx.fillStyle = 'rgba(0,3,6,' + (0.81 - 0.68 * lamps) + ')';
      ctx.fillRect(0, 0, W, H);
      panel.update(s);
      ctx.drawImage(panel.canvas, ...FlightDeck.readout);
      ctx.restore();
    }
    return { resize, render, type: 'canvas2d' };
  }

  function build(canvas, images, vistas) {
    const separateFiles = location.protocol === 'file:' && !window.embeddedPNG;
    const gl =
      !separateFiles && window.THREE
        ? canvas.getContext('webgl2', {
            antialias: true,
            alpha: false,
            powerPreference: 'low-power',
          })
        : null;
    return gl ? webgl(canvas, gl, images, vistas) : canvasView(canvas, images, vistas);
  }
  return { build };
})();
