(() => {
'use strict';
/* ====================== Constantes ====================== */
const IW = 1224, IH = 864;                   // tamanho das fotos
const COATS = ['preto', 'rajado', 'branco', 'siames'];
const FOOT = 22, TOPBAR = 54;
const $ = (s) => document.querySelector(s);
const stage = $('#stage'), cv = $('#gl'), maoEl = $('#mao'), panel = $('#panel');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = (typeof window.__v === 'string') ? window.__v : '20261129a';

/* nós do rabo (centro, em px da foto): os 2 primeiros ficam sob a anca, o nó 2 é a raiz fixa */
const TAIL_SRC = [[836.0,343.5],[862.4,349.8],[888.6,355.7],[915.0,361.4],[941.5,366.9],[967.9,372.0],[994.3,376.9],[1020.8,381.6],[1047.4,386.0],[1074.2,390.2],[1100.7,394.0],[1127.5,397.6],[1154.2,400.9],[1181.0,404.0]];
const TAIL_W = [24,28,32,36,35,34,34,33,32,31,29,26,22,16].map((w) => w * 1.35 + 4);
const NT = TAIL_SRC.length, PIN = 2;

/* ====================== WebGL ====================== */
const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' }) || cv.getContext('experimental-webgl');
if (!gl) { $('#nogl').style.display = 'grid'; return; }

const VS = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#define NT ${NT}
uniform sampler2D uA, uB, uPA, uPB, uMask, uFlow;
uniform vec2  uRes, uOff, uImg;
uniform float uMix, uBelly, uTime, uPurr, uEyes, uBreath;
uniform vec2  uLean;
uniform vec2  uSrc[NT];
uniform vec2  uBent[NT];
uniform vec4  uBox;

const vec2 DIM = vec2(1224., 864.);

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
vec2 mirrorUV(vec2 u){ return 1. - abs(1. - mod(u, 2.)); }
float bodyMask(vec2 p){
  vec2 d = (p - vec2(.50,.46)) / vec2(.38,.30);
  return 1. - smoothstep(.55, 1., dot(d,d));
}
vec2 warp(vec2 p){
  float bm = bodyMask(p);
  p -= uLean * bm;
  p.y += sin(uTime*150.)*0.0006*uPurr*bm;
  // barriguinha: aumenta/diminui o corpo ao redor da barriga (platô + queda suave)
  float v = uBelly;
  float a = (v > 0. ? v*.52 : v*.26) + uBreath;
  vec2 c = vec2(.50,.52);
  vec2 d = (p - c) / vec2(.207,.20);
  float w = 1. - smoothstep(.50, 1.25, length(d));
  p = c + (p - c) / (1. + a*w);
  return p;
}
// rabo dobrável: malha deformada ao longo da curva dobrada (px da foto -> px da foto original)
vec2 tailMap(vec2 q, out float ok){
  ok = 0.;
  if (q.x < uBox.x || q.y < uBox.y || q.x > uBox.z || q.y > uBox.w) return q;
  float best = 1e9; vec2 res = q;
  for (int i = 0; i < NT-1; i++) {
    vec2 a = uBent[i], b = uBent[i+1], ab = b - a;
    float l2 = dot(ab,ab);
    float uc = clamp(dot(q - a, ab) / l2, 0., 1.);
    vec2 pr = a + ab*uc;
    vec2 off = q - pr;
    float d = dot(off,off);
    if (d < best) {
      best = d;
      vec2 sa = uSrc[i], sab = uSrc[i+1] - sa;
      vec2 t0 = ab * inversesqrt(l2), t1 = sab * inversesqrt(dot(sab,sab));
      float c = dot(t0,t1), s = t0.x*t1.y - t0.y*t1.x;      // gira o deslocamento da curva dobrada para a original
      res = sa + sab*uc + vec2(c*off.x - s*off.y, s*off.x + c*off.y);
    }
  }
  ok = 1.;
  return res;
}

void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = (fc - uOff) / uImg;
  vec2 p = warp(uv);

  // pelo se mexendo sob a mão
  vec2 pc = clamp(p, 0., 1.);
  vec2 fl = texture2D(uFlow, pc).rg*2. - 1.;
  float m = length(fl);
  vec2 dir = fl / (m + 1e-4);
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 q = p * DIM;
  float along = dot(q, dir), across = dot(q, perp);
  float s1 = vnoise(vec2(along*.045, across*.62));
  float s2 = vnoise(vec2(along*.11 + 17., across*1.7));
  float strand = s1*.65 + s2*.35;
  p -= dir * m * .03 + perp * (strand - .5) * m * .012;
  float e = .006;
  float gxm = length(texture2D(uFlow, clamp(p+vec2(e,0.),0.,1.)).rg*2.-1.) - length(texture2D(uFlow, clamp(p-vec2(e,0.),0.,1.)).rg*2.-1.);
  float gym = length(texture2D(uFlow, clamp(p+vec2(0.,e),0.,1.)).rg*2.-1.) - length(texture2D(uFlow, clamp(p-vec2(0.,e),0.,1.)).rg*2.-1.);
  float ridge = (-gxm*.6 - gym*.8);

  vec2 su = mirrorUV(p);
  // rabo: coordenadas de origem + máscara
  float ok;
  vec2 pt = tailMap(p * DIM, ok);
  vec2 tu = clamp(pt / DIM, 0., 1.);
  float tm = ok > .5 ? texture2D(uMask, tu).r : 0.;

  float oks; vec2 ps = tailMap(p * DIM - vec2(7., 11.), oks);
  float shd = oks > .5 ? texture2D(uMask, clamp(ps / DIM, 0., 1.)).r : 0.;
  float shk = 1. - .26 * shd * (1. - tm);
  vec3 cA = mix(texture2D(uPA, su).rgb * shk, texture2D(uA, tu).rgb, tm);
  vec3 col = cA;
  if (uMix > .001) {
    vec3 cB = mix(texture2D(uPB, su).rgb * shk, texture2D(uB, tu).rgb, tm);
    col = mix(cA, cB, uMix);
  }

  float lum = dot(col, vec3(.3,.59,.11));
  float sheen = (strand - .5) * .55 + dot(dir, vec2(.35,-.75)) * .16;
  col *= 1. + m * sheen * (.55 + .9*(1.-lum*.6));
  col *= 1. + ridge * .55;
  col += m * (strand - .5) * .03;

  float bd = clamp(uBelly, -1., 1.);
  vec2 dd = (p - vec2(.60,.58)) / vec2(.30,.26);
  col *= 1. + .05 * max(bd,0.) * (1. - clamp(dot(dd,dd),0.,1.));

  vec2 vq = fc/uRes - .5;
  col *= 1. - .22 * pow(clamp(length(vq*vec2(1.,1.15))*1.25, 0., 1.5), 2.6);
  col += (hash(fc + uTime*61.) - .5) * .02;
  gl_FragColor = vec4(col, 1.);
}`;

function sh(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); $('#nogl').style.display = 'grid'; return; }
gl.useProgram(prog);
const buf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
const loc = gl.getAttribLocation(prog, 'p');
gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
const U = {};
['uA','uB','uPA','uPB','uMask','uFlow','uRes','uOff','uImg','uMix','uBelly','uTime','uPurr','uEyes','uBreath','uLean','uBox'].forEach((n) => U[n] = gl.getUniformLocation(prog, n));
U.uSrc = gl.getUniformLocation(prog, 'uSrc[0]'); U.uBent = gl.getUniformLocation(prog, 'uBent[0]');

function mkTex() {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function loadTex(url, fmt) {
  const t = mkTex(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([210, 200, 185]));
  const im = new Image();
  im.onload = () => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); };
  im.src = url;
  return t;
}
const coatTex = {}, plateTex = {};
COATS.forEach((c) => { coatTex[c] = loadTex(`img/${c}.jpg?v=${V}`); plateTex[c] = loadTex(`img/${c}-p.jpg?v=${V}`); });
const maskTex = loadTex(`img/tail-mask.png?v=${V}`);

/* campo de movimento do pelo */
const GW = 153, GH = 108;
const fx = new Float32Array(GW * GH), fy = new Float32Array(GW * GH);
const fbytes = new Uint8Array(GW * GH * 3);
const flowTex = mkTex();
gl.bindTexture(gl.TEXTURE_2D, flowTex);
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
for (let i = 0; i < GW*GH; i++) { fbytes[i*3] = 128; fbytes[i*3+1] = 128; fbytes[i*3+2] = 128; }
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, GW, GH, 0, gl.RGB, gl.UNSIGNED_BYTE, fbytes);
let flowEnergy = 0;

/* ====================== Estado ====================== */
const S = {
  coatA: 'rajado', coatB: 'rajado', mix: 0, trans: false,
  belly: 0, bellyTarget: 0, breath: 0,
  purr: 0, petting: 0, eyes: 0, lean: [0, 0],
  hand: { x: -999, y: -999, vis: false, over: false, body: false, tail: false, t: 0 },
  speed: 0, dirx: 0, diry: 1, lastEv: 0, lastPet: -1e9, petted: false,
};

/* ====================== Layout ====================== */
const L = { W: 0, H: 0, s: 1, ox: 0, oy: 0, dpr: 1, handW: 110, iw: 1, ih: 1, side: false };
let slow = 0, nF = 0, qLevel = 1;
function layout() {
  const vw = innerWidth, vh = innerHeight;
  const side = vw >= 880 && vw / vh > 1.25;
  L.side = side;
  panel.classList.toggle('side', side);
  let sx, sy, sw, sh;
  if (side) {
    const pw = 290, gap = 22, availH = vh - FOOT - TOPBAR - 14;
    sw = Math.min(vw - pw - gap - 60, Math.round(availH * IW / IH)); sw = Math.max(520, sw); sh = Math.round(sw * IH / IW);
    const group = sw + gap + pw;
    sx = Math.round((vw - group) / 2); sy = TOPBAR + Math.max(0, Math.round((availH - sh) / 2));
    panel.style.cssText = `left:${sx + sw + gap}px;width:${pw}px;top:${sy + Math.round(sh / 2 - 100)}px;bottom:auto`;
    stage.classList.add('card'); stage.classList.remove('fade');
  } else {
    panel.style.cssText = `left:10px;right:10px;bottom:${FOOT + 4}px;top:auto;width:auto`;
    const ph = panel.offsetHeight;
    const availH = vh - TOPBAR - FOOT - ph - 12;
    sw = vw; sh = Math.round(sw * IH / IW);
    if (sh > availH) { sh = Math.max(180, Math.floor(availH)); sw = Math.round(sh * IW / IH); }
    sx = Math.round((vw - sw) / 2); sy = TOPBAR + Math.max(0, Math.round((availH - sh) / 2));
    stage.classList.remove('card'); stage.classList.add('fade');
  }
  Object.assign(stage.style, { left: sx + 'px', top: sy + 'px', width: sw + 'px', height: sh + 'px' });
  L.W = sw; L.H = sh;
  L.s = Math.max(sw / IW, sh / IH);
  L.iw = L.s * IW; L.ih = L.s * IH;
  L.ox = (sw - L.iw) / 2; L.oy = (sh - L.ih) / 2;
  let dpr = Math.min(devicePixelRatio || 1, 2);
  if (L.W * L.H * dpr * dpr > 2.4e6) dpr = Math.sqrt(2.4e6 / (L.W * L.H));
  dpr = Math.max(0.9, dpr * qLevel); L.dpr = dpr;
  cv.width = Math.round(L.W * dpr); cv.height = Math.round(L.H * dpr);
  gl.viewport(0, 0, cv.width, cv.height);
  L.handW = clamp(L.iw * 0.15, 72, 140);
  maoEl.style.width = L.handW + 'px';
  const ac = S.coatB; $('#bgblur').style.backgroundImage = `url(img/bg.jpg?v=${V})`;
}
addEventListener('resize', layout);
addEventListener('orientationchange', () => setTimeout(layout, 120));

/* ====================== Geometria ====================== */
const toImg = (x, y) => [(x - L.ox) / L.s, (y - L.oy) / L.s];                 // css -> px da foto (espaço de saída)
// mesma deformação da barriga do shader (saída -> foto)
function bellyWarp(u, v) {
  const b = S.belly, a = (b > 0 ? b * .52 : b * .26) + S.breath;
  const dx = (u - .50) / .207, dy = (v - .52) / .20;
  const w = 1 - sstep(.50, 1.25, Math.hypot(dx, dy));
  return [.50 + (u - .50) / (1 + a * w), .52 + (v - .52) / (1 + a * w)];
}
function outToSrc(px, py) { const r = bellyWarp(px / IW, py / IH); return [r[0] * IW, r[1] * IH]; }
function srcToOut(px, py) {   // inversão numérica
  let qx = px, qy = py;
  for (let i = 0; i < 4; i++) { const w = outToSrc(qx, qy); qx += px - w[0]; qy += py - w[1]; }
  return [qx, qy];
}
function onBody(px, py) {      // px da foto (1152x864)
  const el = (cx, cy, rx, ry) => { const x = (px - cx) / rx, y = (py - cy) / ry; return x * x + y * y < 1; };
  if (el(221, 425, 120, 100)) return true;                       // cabeça
  const ax = 436, ay = 395, bx = 776, by = 400;                  // tronco
  const abx = bx - ax, aby = by - ay, t = clamp(((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby), 0, 1);
  if (Math.hypot(px - (ax + abx * t), py - (ay + aby * t)) < 150) return true;
  return el(426, 540, 85, 100) || el(866, 520, 80, 105) || el(556, 500, 150, 70);   // patas
}

const now0 = () => performance.now() / 1000;
/* ====================== Rabo: simulação (corrente de molas) ====================== */
const Tl = (() => {
  const P = TAIL_SRC.map((p) => [p[0], p[1]]), Q = TAIL_SRC.map((p) => [p[0], p[1]]);
  const rest = []; let total = 0;
  for (let i = 0; i < NT - 1; i++) { rest.push(Math.hypot(TAIL_SRC[i+1][0] - TAIL_SRC[i][0], TAIL_SRC[i+1][1] - TAIL_SRC[i][1])); total += rest[i]; }
  // distância ao longo da corrente até o pino -> rigidez
  const dPin = TAIL_SRC.map((_, i) => { let d = 0; const a = Math.min(i, PIN), b = Math.max(i, PIN); for (let k = a; k < b; k++) d += rest[k]; return d; });
  const kS = dPin.map((d) => 0.016 + 0.16 * Math.exp(-Math.pow(d / (total * 0.16), 2)));
  const arr = new Float32Array(NT * 2), srcArr = new Float32Array(NT * 2);
  TAIL_SRC.forEach((p, i) => { srcArr[i*2] = p[0]; srcArr[i*2+1] = p[1]; });
  const restAng = TAIL_SRC.map((p) => TAIL_SRC.map((q) => Math.atan2(q[1] - p[1], q[0] - p[0])));
  const T = { P, grab: false, ih: 0, hx: 0, hy: 0, pull: 0, arr, srcArr, box: [0, 0, 0, 0], time: 0, nextFlick: now0() + 9, energy: 0 };

  T.nearest = (x, y) => {      // ponto mais próximo na curva dobrada -> {d, idx(float), w}
    let best = 1e9, bi = 0;
    for (let i = 0; i < NT - 1; i++) {
      const ax = P[i][0], ay = P[i][1], bx = P[i+1][0], by = P[i+1][1], abx = bx - ax, aby = by - ay;
      const u = clamp(((x - ax) * abx + (y - ay) * aby) / (abx * abx + aby * aby), 0, 1);
      const d = Math.hypot(x - (ax + abx * u), y - (ay + aby * u));
      if (d < best) { best = d; bi = i + u; }
    }
    const i0 = Math.min(NT - 1, Math.round(bi));
    return { d: best, idx: bi, w: TAIL_W[i0] };
  };
  T.flick = (amt) => {      // empurrãozinho: o rabo dá uma balançada
    for (let i = 0; i < NT; i++) {
      if (i === PIN) continue;
      const j = clamp(i + (i > PIN ? 1 : -1), 0, NT - 1), k = clamp(i - (i > PIN ? 1 : -1), 0, NT - 1);
      let tx = P[j][0] - P[k][0], ty = P[j][1] - P[k][1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const f = amt * Math.min(1, dPin[i] / (total * 0.5)) * (i > PIN ? 1 : -0.8);
      Q[i][0] += ty * f; Q[i][1] -= tx * f;
    }
  };
  T.step = (grabbing, hx, hy, strength, now) => {
    const damp = 0.978;
    // balanço sutil de repouso + tremidinha do ronronar
    T.time += 1 / 60;
    for (let i = 0; i < NT; i++) {
      if (i === PIN) { P[i][0] = TAIL_SRC[i][0]; P[i][1] = TAIL_SRC[i][1]; Q[i][0] = P[i][0]; Q[i][1] = P[i][1]; continue; }
      const vx = (P[i][0] - Q[i][0]) * damp, vy = (P[i][1] - Q[i][1]) * damp;
      Q[i][0] = P[i][0]; Q[i][1] = P[i][1];
      let ax = (TAIL_SRC[i][0] - P[i][0]) * kS[i], ay = (TAIL_SRC[i][1] - P[i][1]) * kS[i];
      const wob = Math.min(1, dPin[i] / (total * 0.45)) * (0.006 + 0.012 * S.purr);
      const ph = T.time * 2.1 + i * 0.35 * (i > PIN ? 1 : -1);
      ax += Math.cos(ph) * wob * 0.7; ay += Math.sin(ph) * wob;
      P[i][0] += vx + ax; P[i][1] += vy + ay;
    }
    if (grabbing) {
      const ih = T.ih, i0 = Math.floor(ih), fr = ih - i0;
      const gx = lerp(P[i0][0], P[Math.min(NT - 1, i0 + 1)][0], fr), gy = lerp(P[i0][1], P[Math.min(NT - 1, i0 + 1)][1], fr);
      for (let i = 0; i < NT; i++) {
        if (i === PIN) continue;
        const g = Math.exp(-Math.pow((i - ih) / 2.1, 2)) * strength;
        P[i][0] += (hx + (P[i][0] - gx) - P[i][0]) * g; P[i][1] += (hy + (P[i][1] - gy) - P[i][1]) * g;
      }
    }
    // curvatura limitada (sem "quinas") + comprimento (estica até ~45% e volta)
    for (let it = 0; it < 4; it++) {
      for (const dir of [1, -1]) {
        for (let j = PIN + dir; j >= 0 && j < NT; j += dir) {
          const pa = P[j - dir], pb = P[j];
          const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1e-3;
          const ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
          let prevAng, turn;
          const rj = restAng[j - dir][j];
          if (j - dir === PIN) { prevAng = rj; turn = 0; }
          else { const p2 = P[j - 2 * dir]; prevAng = Math.atan2(pa[1] - p2[1], pa[0] - p2[0]); turn = rj - restAng[j - 2 * dir][j - dir]; }
          const want = prevAng + turn;
          let diff = ang - want; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          const lim = (j - dir === PIN) ? 0.42 : 0.26;
          if (Math.abs(diff) > lim) {
            const na = want + Math.sign(diff) * lim;
            pb[0] = pa[0] + Math.cos(na) * len; pb[1] = pa[1] + Math.sin(na) * len;
          }
        }
      }
      for (let i = 0; i < NT - 1; i++) {
        const dx = P[i+1][0] - P[i][0], dy = P[i+1][1] - P[i][1], d = Math.hypot(dx, dy) || 1e-3;
        const lo = rest[i] * 0.88, hi = rest[i] * 1.45;
        const tgt = clamp(d, lo, hi); if (tgt === d) continue;
        const diff = (d - tgt) / d;
        const wa = i === PIN ? 0 : (i + 1 === PIN ? 1 : 0.5), wb = i + 1 === PIN ? 0 : (i === PIN ? 1 : 0.5);
        P[i][0] += dx * diff * wa; P[i][1] += dy * diff * wa; P[i+1][0] -= dx * diff * wb; P[i+1][1] -= dy * diff * wb;
      }
    }
    for (let i = 0; i < NT; i++) {   // estabilidade: limita velocidade
      let vx = P[i][0] - Q[i][0], vy = P[i][1] - Q[i][1]; const vm = Math.hypot(vx, vy), mx = grabbing ? 14 : 18;
      if (vm > mx) { vx = vx / vm * mx; vy = vy / vm * mx; }
      if (grabbing) { vx *= 0.7; vy *= 0.7; }
      Q[i][0] = P[i][0] - vx; Q[i][1] = P[i][1] - vy;
    }
    // caixa envolvente + energia (para saber se precisa redesenhar)
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, e = 0;
    for (let i = 0; i < NT; i++) {
      x0 = Math.min(x0, P[i][0]); y0 = Math.min(y0, P[i][1]); x1 = Math.max(x1, P[i][0]); y1 = Math.max(y1, P[i][1]);
      e += Math.abs(P[i][0] - TAIL_SRC[i][0]) + Math.abs(P[i][1] - TAIL_SRC[i][1]);
    }
    for (let i = 0; i < NT; i++) {
      let sx = P[i][0], sy = P[i][1];
      if (i > 0 && i < NT - 1 && i !== PIN) { sx = 0.25 * P[i-1][0] + 0.5 * P[i][0] + 0.25 * P[i+1][0]; sy = 0.25 * P[i-1][1] + 0.5 * P[i][1] + 0.25 * P[i+1][1]; }
      arr[i*2] = sx; arr[i*2+1] = sy;
    }
    T.energy = e;
    T.box = [x0 - 150, y0 - 150, x1 + 150, y1 + 150];
  };
  T.step(false, 0, 0, 0, 0);
  return T;
})();

/* ====================== Carinho ====================== */
function stamp(u, v, dx, dy, mag) {
  const Rpx = L.handW * 0.55 / L.s;
  const gx = u * GW, gy = v * GH;
  const rc = Math.ceil(Rpx / (IW / GW) * 1.7) + 1, rr = Math.ceil(Rpx / (IH / GH) * 1.7) + 1;
  const i0 = Math.max(0, Math.floor(gx - rc)), i1 = Math.min(GW - 1, Math.ceil(gx + rc));
  const j0 = Math.max(0, Math.floor(gy - rr)), j1 = Math.min(GH - 1, Math.ceil(gy + rr));
  const tx = dx * mag, ty = dy * mag;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const ex = ((i + .5) / GW - u) * IW, ey = ((j + .5) / GH - v) * IH;
    const w = Math.exp(-(ex*ex + ey*ey) / (Rpx * Rpx) * 1.6) * 0.5;
    const k = j * GW + i;
    fx[k] += (tx - fx[k]) * w; fy[k] += (ty - fy[k]) * w;
  }
  flowEnergy = 1;
}
// o que o ponto (css) toca? em coordenadas da foto
function hit(x, y) {
  const [ox, oy] = toImg(x, y);
  const [sx, sy] = outToSrc(ox, oy);
  const tn = Tl.nearest(sx, sy);
  const tail = tn.d < tn.w * 1.12;
  const body = !tail && onBody(sx, sy);
  return { sx, sy, tail, body, tn, u: sx / IW, v: sy / IH, ou: ox / IW, ov: oy / IH };
}

function onMove(x, y, now) {
  const H = S.hand;
  const h = hit(x, y);
  const cat = h.body || h.tail;
  const dt = Math.max(8, now - (H.t || now - 16));
  const px = H.x, py = H.y;
  const moved = H.vis && px > -900;
  let vx = 0, vy = 0, d = 0;
  if (moved) { vx = x - px; vy = y - py; d = Math.hypot(vx, vy); }
  const wasOver = H.over;
  H.x = x; H.y = y; H.vis = true; H.t = now; H.over = cat; H.body = h.body; H.tail = h.tail;
  if (cat && !wasOver) H.contact = now;
  if (h.tail && !(H.tailPrev)) Tl.flick(1.4);
  H.tailPrev = h.tail;
  if (moved && d > 0.2) {
    S.speed = S.speed * 0.6 + (d / dt * 1000) * 0.4;
    const nx = vx / d, ny = vy / d;
    S.dirx = S.dirx * 0.6 + nx * 0.4; S.diry = S.diry * 0.6 + ny * 0.4;
    if (cat) {
      const mag = clamp(S.speed / 650, 0.18, 1), dl = Math.hypot(S.dirx, S.diry) || 1;
      const steps = Math.max(1, Math.ceil(d / (L.handW * 0.18)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps, hh = hit(px + vx * t, py + vy * t);
        if (hh.body || hh.tail) stamp(hh.ou, hh.ov, S.dirx / dl, S.diry / dl, mag);
      }
      S.lastPet = now;
      if (!S.petted) { S.petted = true; $('#hint').classList.add('hide'); }
    }
  }
  S.lastEv = now;
}

/* ====================== Entrada ====================== */
const ui = '#panel,.tbtns,#start';
stage.addEventListener('pointermove', (e) => {
  const r = stage.getBoundingClientRect();
  onMove(e.clientX - r.left, e.clientY - r.top, performance.now());
}, { passive: true });
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#start')) return;
  const H = S.hand; H.x = -999; H.t = 0;
  const r = stage.getBoundingClientRect();
  onMove(e.clientX - r.left, e.clientY - r.top, performance.now());
  H.down = true; H.press = true;
  try { stage.setPointerCapture(e.pointerId); } catch (_) {}
  Snd.start();
});
function release(e) {
  const H = S.hand; H.down = false;
  if (e.pointerType === 'touch') { H.t = 0; H.x = -999; H.vis = false; H.over = false; H.body = false; H.tail = false; H.tailPrev = false; }
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { const H = S.hand; H.vis = false; H.x = -999; H.over = false; H.body = false; H.tail = false; H.tailPrev = false; } });
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => setCoat(b.dataset.coat)));
function setCoat(c) {
  if (!COATS.includes(c)) return;
  document.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.coat === c)));
  const shown = S.trans ? (S.mix > 0.5 ? S.coatB : S.coatA) : S.coatA;
  if (c === shown && !S.trans) return;
  S.coatA = shown; S.coatB = c; S.mix = 0; S.trans = c !== shown;
  Snd.blip();
}
const bellyEl = $('#belly');
const bellyFromSlider = (sv) => { sv = +sv; return sv >= 40 ? (sv - 40) / 60 : (sv - 40) / 40; };
bellyEl.addEventListener('input', () => { S.bellyTarget = bellyFromSlider(bellyEl.value); });
bellyEl.addEventListener('pointerdown', () => Snd.start());
$('#btnMusic').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); Snd.start(); Snd.setMusic(on); });
$('#btnSfx').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); Snd.start(); Snd.setSfx(on); });
$('#startBtn').addEventListener('click', () => { Snd.start(); $('#start').classList.add('gone'); setTimeout(() => $('#hint').classList.add('hide'), 9000); });
$('#start').addEventListener('pointerdown', () => Snd.start());
$('#handle').addEventListener('click', () => {
  const closed = panel.classList.toggle('closed');
  $('#handle').setAttribute('aria-expanded', String(!closed)); layout();
});

/* ====================== Corações ====================== */
const heartsEl = $('#hearts'); let lastHeart = 0;
function heart(x, y) {
  const el = document.createElement('div'); el.className = 'heart';
  el.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.8 6.3 4.8c2 0 3.6 1.1 4.4 2.6.1.2.4.2.5 0 .8-1.5 2.4-2.6 4.4-2.6 3.3 0 5.4 3.4 3.9 6.9C19.5 16.4 12 21 12 21z"/></svg>';
  el.style.left = (x - 10) + 'px'; el.style.top = (y - 30) + 'px'; el.style.setProperty('--dx', ((Math.random() - .5) * 60) + 'px');
  heartsEl.appendChild(el); setTimeout(() => el.remove(), 1800);
}

/* ====================== A mão (animada) ====================== */
const fing = [...maoEl.querySelectorAll('.fg')];
const Hand = { x: 0, y: 0, vx: 0, vy: 0, rot: 0, press: 0, pet: 0, phase: 0, grip: 0, init: false };
// mão suave: segue o ponteiro com amortecimento forte (sem mola, sem overshoot), nada de tremer
function updateHand(f, now, dtS) {
  const H = S.hand;
  if (!(H.vis && H.x > -900)) { maoEl.classList.remove('show'); Hand.init = false; Hand.pet = 0; return; }
  if (!Hand.init) { Hand.x = H.x; Hand.y = H.y; Hand.vx = Hand.vy = 0; Hand.init = true; }
  const k = 1 - Math.exp(-dtS * 9);                    // seguir (heavy damping)
  const nx = Hand.x + (H.x - Hand.x) * k, ny = Hand.y + (H.y - Hand.y) * k;
  const kv = 1 - Math.exp(-dtS * 6);
  Hand.vx += ((nx - Hand.x) / Math.max(dtS, 1e-3) - Hand.vx) * kv; Hand.vy += ((ny - Hand.y) / Math.max(dtS, 1e-3) - Hand.vy) * kv;
  Hand.x = nx; Hand.y = ny;
  // inclinação leve acompanhando a direção, bem suavizada
  const rotT = clamp(Hand.vx * 0.022, -9, 9);
  Hand.rot += (rotT - Hand.rot) * (1 - Math.exp(-dtS * 3.2));
  // encosta no gato: afunda devagar (sem quicar)
  const pT = H.over ? 1 : 0;
  Hand.press += (pT - Hand.press) * (1 - Math.exp(-dtS * 4.5));
  // fazendo carinho de verdade? (tocando e mexendo)
  const stroking = H.over && (now - S.lastEv < 450) && S.speed > 20 ? 1 : 0;
  Hand.pet += (stroking - Hand.pet) * (1 - Math.exp(-dtS * 2.2));
  Hand.phase += dtS * (Math.PI * 2 / 2.8) * (0.25 + 0.75 * Hand.pet);   // ~2,8 s por abrir/fechar
  const open = 0.5 - 0.5 * Math.cos(Hand.phase);        // 0 fechado .. 1 aberto
  Hand.grip += ((Tl.grab ? 1 : 0) - Hand.grip) * (1 - Math.exp(-dtS * 5));
  const w = L.handW, h = w * 743 / 240;
  const pr = Hand.press;
  const sc = 1.06 - 0.10 * pr;
  maoEl.style.transform = `translate(${(Hand.x - w * 0.5 + w * 0.42 * Hand.grip).toFixed(2)}px,${(Hand.y - h * 0.40 + h * 0.06 * Hand.grip).toFixed(2)}px) rotate(${(Hand.rot - 7 * Hand.grip).toFixed(2)}deg) scale(${sc.toFixed(3)},${(sc * (1 - 0.03 * pr)).toFixed(3)})`;
  maoEl.style.filter = H.over ? 'drop-shadow(0 4px 4px rgba(30,18,10,.45))' : 'drop-shadow(0 14px 10px rgba(30,18,10,.28))';
  const amt = 0.25 + 0.75 * Hand.pet;
  fing.forEach((el, i) => {
    const c = i - 1.5;
    const rot = c * (1.4 + 6.5 * open * amt) * (0.6 + 0.4 * pr);
    const scY = 1 - 0.05 * (1 - open) * amt - 0.04 * pr;
    el.style.transform = `rotate(${rot.toFixed(2)}deg) scaleY(${scY.toFixed(3)})`;
  });
  maoEl.classList.add('show');
}

/* ====================== Loop ====================== */
let tPrev = performance.now(), T0 = tPrev;
const upU = new Float32Array(2);
function frame(now) {
  requestAnimationFrame(frame);
  const dtS = Math.min(0.05, (now - tPrev) / 1000); tPrev = now;
  const f = dtS * 60;
  const H = S.hand;
  if (++nF > 30 && !document.hidden && !/noadapt/.test(location.search)) {
    slow += dtS > 0.026 ? 1 : -0.2; if (slow < 0) slow = 0;
    if (slow > 45 && L.dpr > 1.0) { slow = 0; qLevel *= 0.8; layout(); }
  }

  if (now - S.lastEv > 70) S.speed *= Math.pow(0.88, f);
  const catTouch = H.vis && H.over && now - S.lastEv < 350;
  const moving = catTouch && S.speed > 25;

  const presT = (H.vis && H.body) ? 1 : 0;
  S.petting += (presT - S.petting) * (1 - Math.pow(presT ? 0.93 : 0.97, f));
  const I = clamp(S.speed / 650, 0, 1);
  const recent = (now - S.lastPet) < 1100;
  let purrT = 0;
  if (H.vis && H.over && (moving || recent)) purrT = 0.22 + 0.78 * Math.pow(I, 0.75);
  else if (recent) purrT = 0.2;
  const up = purrT > S.purr;
  S.purr += (purrT - S.purr) * (1 - Math.pow(up ? 0.86 : 0.975, f));
  if (S.purr < 0.002) S.purr = 0;
  S.eyes += (clamp(S.petting * 0.85 + S.purr * 0.35, 0, 1) - S.eyes) * (1 - Math.pow(0.95, f));

  // lean do corpo (só no corpo)
  let tl = [0, 0];
  if (H.vis && H.body) { const h = hit(H.x, H.y); tl = [(h.u - 0.5) * 0.045, (h.v - 0.5) * 0.03]; }
  S.lean[0] += (tl[0] - S.lean[0]) * (1 - Math.pow(0.94, f));
  S.lean[1] += (tl[1] - S.lean[1]) * (1 - Math.pow(0.94, f));

  S.belly += (S.bellyTarget - S.belly) * (1 - Math.pow(0.85, f));
  const t = (now - T0) / 1000;
  S.breath = Math.sin(t * 1.9) * 0.012 * (1 + S.purr * 0.8);

  if (S.trans) { S.mix += dtS / 0.55; if (S.mix >= 1) { S.coatA = S.coatB; S.mix = 0; S.trans = false; } }

  // ---- rabo: agarra, estica, acompanha a mão; solta e balança ----
  let grabbing = false, hx = 0, hy = 0, strength = 0;
  if (H.vis && H.x > -900) {
    const h = hit(H.x, H.y);
    if (!Tl.grab && h.tail && H.down) { Tl.grab = true; Tl.ih = h.tn.idx; }   // segura o rabo (dedo/botão pressionado)
    if (Tl.grab && !H.down) Tl.grab = false;
    if (Tl.grab) {
      grabbing = true;
      const [ox, oy] = toImg(H.x, H.y); const sp = outToSrc(ox, oy); hx = sp[0]; hy = sp[1];
      strength = 0.16 + 0.24 * clamp(S.speed / 350, 0, 1);
    }
  } else Tl.grab = false;
  if (Tl.wasGrab && !grabbing) { Tl.fq = [[now + 120, 3.4], [now + 650, 2.4], [now + 1150, 1.6], [now + 1700, 1.0]]; Tl.nextFlick = now / 1000 + 5; }
  Tl.wasGrab = grabbing;
  if (Tl.fq && Tl.fq.length && now >= Tl.fq[0][0]) { const q = Tl.fq.shift(); Tl.flick(q[1] * (q[1] > 2 && Tl.fq.length % 2 ? -1 : 1)); }
  Tl.pull += ((grabbing ? 1 : 0) - Tl.pull) * 0.2;
  if (now / 1000 > Tl.nextFlick) { Tl.nextFlick = now / 1000 + 4 + Math.random() * 6; if (!grabbing) Tl.flick(0.6 + Math.random() * 0.7); }
  if (S.purr > 0.5 && Math.random() < 0.004 * f) Tl.flick(0.35);
  const steps = Math.min(3, Math.max(1, Math.round(f)));
  for (let s = 0; s < steps; s++) Tl.step(grabbing, hx, hy, strength, now);

  // campo do pelo
  if (flowEnergy > 0) {
    const dec = S.hold ? 1 : Math.pow(0.955, f); let mx = 0;
    for (let i = 0; i < fx.length; i++) {
      let a = fx[i] * dec, b = fy[i] * dec;
      if (Math.abs(a) < 0.004) a = 0; if (Math.abs(b) < 0.004) b = 0;
      fx[i] = a; fy[i] = b;
      const m = Math.abs(a) + Math.abs(b); if (m > mx) mx = m;
      fbytes[i*3] = 128 + Math.round(a * 127); fbytes[i*3+1] = 128 + Math.round(b * 127); fbytes[i*3+2] = 128;
    }
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, flowTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RGB, gl.UNSIGNED_BYTE, fbytes);
    if (mx === 0) flowEnergy = 0;
  }

  Snd.update(S.purr, I, moving, dtS);

  if (S.purr > 0.35 && now - lastHeart > 520 - S.purr * 260 && H.vis) { lastHeart = now; heart(H.x + (Math.random() - .5) * L.handW * .6, H.y - L.handW * .2); }

  updateHand(f, now, dtS);

  // desenha
  gl.useProgram(prog);
  const bind = (unit, tex, name) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U[name], unit); };
  bind(0, coatTex[S.coatA], 'uA'); bind(1, coatTex[S.coatB], 'uB');
  bind(2, plateTex[S.coatA], 'uPA'); bind(3, plateTex[S.coatB], 'uPB');
  bind(4, maskTex, 'uMask'); bind(5, flowTex, 'uFlow');
  gl.uniform2f(U.uRes, cv.width, cv.height);
  gl.uniform2f(U.uOff, L.ox * L.dpr, L.oy * L.dpr);
  gl.uniform2f(U.uImg, L.iw * L.dpr, L.ih * L.dpr);
  gl.uniform1f(U.uMix, S.trans ? S.mix : 0);
  gl.uniform1f(U.uBelly, S.belly);
  gl.uniform1f(U.uTime, t % 100);
  gl.uniform1f(U.uPurr, S.purr);
  gl.uniform1f(U.uEyes, S.eyes);
  gl.uniform1f(U.uBreath, S.breath);
  gl.uniform2f(U.uLean, S.lean[0], S.lean[1]);
  gl.uniform2fv(U.uSrc, Tl.srcArr); gl.uniform2fv(U.uBent, Tl.arr);
  gl.uniform4f(U.uBox, Tl.box[0], Tl.box[1], Tl.box[2], Tl.box[3]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ====================== Áudio (WebAudio, tudo sintetizado) ====================== */
const Snd = (() => {
  let ctx = null, master, musicG, sfxG, purrG, rubG, rubF, purrSrc, rubSrc;
  let musicOn = true, sfxOn = true, started = false, timer = null;
  let nextT = 0, step = 0, rev, delay;
  const BPM = 56, BEAT = 60 / BPM;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function makePurr(sr) {
    const secs = 4, N = Math.floor(sr * secs), buf = ctx.createBuffer(1, N, sr), d = buf.getChannelData(0);
    const f0 = 25;                                    // batidas por segundo (≈ ronronar real)
    let l1 = 0, l2 = 0, s1 = 0, s2 = 0, pk = 0;
    const a1 = 1 - Math.exp(-2 * Math.PI * 800 / sr), a2 = 1 - Math.exp(-2 * Math.PI * 110 / sr);
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const ph = (t * f0) % 1;
      const env = (1 - Math.exp(-ph * 70)) * Math.exp(-ph * 5.2);
      const breath = 0.62 + 0.38 * Math.sin(2 * Math.PI * t / 2 - 1.2);   // inspira/expira a cada ~2s
      const n = Math.random() * 2 - 1;
      l1 += (n - l1) * a1; l2 += (l1 - l2) * a1;          // passa-baixa
      s1 += (l2 - s1) * a2;                               // tira graves < 85Hz
      const noise = (l2 - s1) * 4.5;
      const tone = Math.sin(2 * Math.PI * 50 * t) * .06 + Math.sin(2 * Math.PI * 100 * t) * .22 + Math.sin(2 * Math.PI * 150 * t) * .2 + Math.sin(2 * Math.PI * 200 * t) * .14 + Math.sin(2 * Math.PI * 300 * t) * .06;
      d[i] = Math.tanh(1.7 * (noise * 1.1 + tone) * env * breath); pk = Math.max(pk, Math.abs(d[i]));
    }
    // costura do loop (fade curto)
    const F = Math.floor(sr * .01);
    for (let i = 0; i < F; i++) { const g = i / F; d[i] *= g; d[N - 1 - i] *= g; }
    for (let i = 0; i < N; i++) d[i] = d[i] / (pk || 1) * .9;
    return buf;
  }
  function makeRub(sr) {
    const N = sr * 2, buf = ctx.createBuffer(1, N, sr), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, pk = 0;                    // ruído rosa (Paul Kellet)
    for (let i = 0; i < N; i++) {
      const w = Math.random() * 2 - 1;
      b0 = .99765 * b0 + w * .0990460; b1 = .96300 * b1 + w * .2965164; b2 = .57000 * b2 + w * 1.0526913;
      d[i] = b0 + b1 + b2 + w * .1848; pk = Math.max(pk, Math.abs(d[i]));
    }
    const F = Math.floor(sr * .05);
    for (let i = 0; i < F; i++) { const g = i / F; d[i] = d[i] * g + d[N - F + i] * (1 - g) * 0; }
    for (let i = 0; i < N; i++) d[i] /= (pk || 1);
    return buf;
  }
  function makeIR(sr, secs, decay) {
    const N = Math.floor(sr * secs), buf = ctx.createBuffer(2, N, sr);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < N; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / N, decay); }
    return buf;
  }

  function init() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC(); const sr = ctx.sampleRate;
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination);
    musicG = ctx.createGain(); musicG.gain.value = 0; musicG.connect(master);
    sfxG = ctx.createGain(); sfxG.gain.value = sfxOn ? 1 : 0; sfxG.connect(master);

    // ronronar
    purrSrc = ctx.createBufferSource(); purrSrc.buffer = makePurr(sr); purrSrc.loop = true;
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 900; pf.Q.value = .5;
    const pf2 = ctx.createBiquadFilter(); pf2.type = 'peaking'; pf2.frequency.value = 180; pf2.gain.value = 4; pf2.Q.value = .8;
    purrG = ctx.createGain(); purrG.gain.value = 0;
    purrSrc.connect(pf); pf.connect(pf2); pf2.connect(purrG); purrG.connect(sfxG); purrSrc.start();

    // barulhinho da mão no pelo (suave)
    rubSrc = ctx.createBufferSource(); rubSrc.buffer = makeRub(sr); rubSrc.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 260;
    rubF = ctx.createBiquadFilter(); rubF.type = 'bandpass'; rubF.frequency.value = 1100; rubF.Q.value = .45;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = .3;
    rubG = ctx.createGain(); rubG.gain.value = 0;
    rubSrc.connect(hp); hp.connect(rubF); rubF.connect(lp); lp.connect(rubG); rubG.connect(sfxG); rubSrc.start();

    // música: reverb + eco
    rev = ctx.createConvolver(); rev.buffer = makeIR(sr, 3.2, 2.6);
    const revG = ctx.createGain(); revG.gain.value = .55; rev.connect(revG); revG.connect(musicG);
    delay = ctx.createDelay(2); delay.delayTime.value = BEAT * .75;
    const fb = ctx.createGain(); fb.gain.value = .33; const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 1800;
    delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(rev); dlp.connect(musicG);
    return true;
  }

  const CH = [ [48,55,59,64,71], [45,55,60,64,67], [41,55,60,64,69], [43,55,59,62,64] ];   // Cmaj7, Am7, Fmaj7, G6/9
  const PENT = [72, 74, 76, 79, 81, 84, 88];
  let lastNote = 76;

  function pad(t, notes, dur) {
    notes.forEach((n, i) => {
      [-5, 5].forEach((det) => {
        const o = ctx.createOscillator(); o.type = i === 0 ? 'sine' : 'triangle'; o.frequency.value = mtof(n); o.detune.value = det;
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
        const peak = i === 0 ? .10 : .05; g.gain.linearRampToValueAtTime(peak, t + dur * .35); g.gain.linearRampToValueAtTime(peak * .8, t + dur * .7); g.gain.linearRampToValueAtTime(0, t + dur + 1.8);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 780; f.Q.value = .4;
        o.connect(f); f.connect(g); g.connect(musicG); g.connect(rev);
        o.start(t); o.stop(t + dur + 2);
      });
    });
  }
  function pluck(t, midi, vel) {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(midi);
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = mtof(midi) * 2.003;
    const g = ctx.createGain(), g2 = ctx.createGain(); g2.gain.value = .18;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + .012); g.gain.exponentialRampToValueAtTime(.0008, t + 2.6);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(musicG); g.connect(delay); g.connect(rev);
    o.start(t); o2.start(t); o.stop(t + 2.8); o2.stop(t + 2.8);
  }
  function schedule() {
    if (!ctx) return;
    while (nextT < ctx.currentTime + 1.3) {
      const bar = Math.floor(step / 8), eighth = step % 8;       // 8 colcheias por compasso de 2 tempos... (4/4 em semínimas = 4 tempos)
      const chord = CH[Math.floor(bar / 2) % CH.length];
      if (step % 16 === 0) pad(nextT, chord.slice(1), BEAT * 8);
      if (step % 16 === 0) { // baixo
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(chord[0] - 12);
        const g = ctx.createGain(); g.gain.setValueAtTime(0, nextT); g.gain.linearRampToValueAtTime(.2, nextT + .8); g.gain.linearRampToValueAtTime(0, nextT + BEAT * 8);
        o.connect(g); g.connect(musicG); o.start(nextT); o.stop(nextT + BEAT * 8 + .1);
      }
      if (eighth % 2 === 0 || Math.random() < .25) {
        if (Math.random() < .46) {
          const tones = PENT.filter((n) => Math.abs(n - lastNote) <= 5 && n !== lastNote);
          const n = tones[Math.floor(Math.random() * tones.length)] || 76; lastNote = n;
          pluck(nextT + (Math.random() * .02), n, .075 + Math.random() * .04);
        }
      }
      nextT += BEAT / 2; step++;
    }
  }
  function start() {
    if (started) { if (ctx && ctx.state === 'suspended') ctx.resume(); return; }
    started = true;
    if (!init()) return;
    if (ctx.state === 'suspended') ctx.resume();
    nextT = ctx.currentTime + .15;
    schedule(); timer = setInterval(schedule, 250);
    musicG.gain.cancelScheduledValues(ctx.currentTime);
    musicG.gain.setValueAtTime(0, ctx.currentTime);
    musicG.gain.linearRampToValueAtTime(musicOn ? .8 : 0, ctx.currentTime + 3);
  }
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });
  return {
    start,
    setMusic(on) { musicOn = on; if (ctx) { musicG.gain.cancelScheduledValues(ctx.currentTime); musicG.gain.setTargetAtTime(on ? .8 : 0, ctx.currentTime, .15); } },
    setSfx(on) { sfxOn = on; if (ctx) sfxG.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, .08); },
    debug() { if (!ctx) return null; const an = ctx.createAnalyser(); an.fftSize = 2048; master.connect(an); return { an, ctx, purr: purrSrc.buffer.getChannelData(0), rub: rubSrc.buffer.getChannelData(0), sr: ctx.sampleRate }; },
    blip() { if (!ctx || !sfxOn) return; const t = ctx.currentTime; const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(660, t); o.frequency.exponentialRampToValueAtTime(880, t + .08); const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.05, t + .01); g.gain.exponentialRampToValueAtTime(.0005, t + .22); o.connect(g); g.connect(sfxG); o.start(t); o.stop(t + .25); },
    update(purr, I, moving, dt) {
      if (!ctx) return; const t = ctx.currentTime;
      purrG.gain.setTargetAtTime(Math.pow(purr, 1.15) * 0.62, t, .06);
      const rub = moving ? Math.pow(I, 0.8) * 0.13 + 0.015 : 0;
      rubG.gain.setTargetAtTime(rub, t, .05);
      rubF.frequency.setTargetAtTime(750 + 1300 * I, t, .08);
    },
  };
})();

/* ====================== Início ====================== */
layout();
requestAnimationFrame(frame);
window.__gato = { S, setCoat, setBelly(v) { bellyEl.value = v; S.bellyTarget = bellyFromSlider(v); S.belly = S.bellyTarget; }, Snd, L, Tl, Hand, hit };
})();
