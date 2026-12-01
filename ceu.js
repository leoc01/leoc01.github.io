// ceu.js - o ceu na placa. O C (src/ceu.c) calcula onde estao os astros e a luz da atmosfera numa tabela
// 48x48 (sol e lua); aqui ela vira textura e o raymarching da cena so consulta (SKY_GLSL). Estrelas,
// planetas, satelites, sol, lua e jatos sao desenhados por cima, na resolucao da tela, escondidos pelo
// relevo, pelas nuvens (G-buffer .w) e pela cabine. Nuvens, Via Lactea e lua sao texturas feitas uma vez.

export const NA = 48, NE = 48;
const HEAD = 64, MAXPT = 160, PT_F = 8, NJET = 5, JET_F = 8, LEN = HEAD + MAXPT * PT_F + NJET * JET_F;
const DISC = 1.5;      // sol e lua 1,5x o tamanho real: no monitor o real parece pequeno demais

// consulta da tabela: usada pela cena, pelas estrelas e pelos discos
export const SKY_GLSL = `
uniform sampler2D uSkyLut;  // ${NA}x${NE} do sol e, acima, o da lua (ja na exposicao)
uniform vec3 uSunDir, uMoonDir;
uniform float uDip, uMoonOn;
const float PI = 3.14159265;
vec3 skyTile(float v, float ca, float off) {
    float u = sqrt(acos(clamp(ca, -1.0, 1.0)) / PI);
    return textureLod(uSkyLut, vec2((u * ${NA - 1}.0 + 0.5) / ${NA}.0, (v * ${NE - 1}.0 + 0.5 + off) / ${NE * 2}.0), 0.0).rgb;
}
vec3 skyRad(vec3 d) {
    float v = sqrt(clamp((asin(clamp(d.z, -1.0, 1.0)) + uDip) / (PI * 0.5), 0.0, 1.0));
    vec2 h = normalize(d.xy + vec2(1e-5, 2e-5));
    vec3 c = skyTile(v, dot(h, normalize(uSunDir.xy + 1e-5)), 0.0);
    if (uMoonOn > 0.5) c += skyTile(v, dot(h, normalize(uMoonDir.xy + 1e-5)), ${NE}.0);
    return c;
}
vec3 skyMap(vec3 x) {
    // metade por canal, metade pelo brilho: o clarao do sol nao vira mancha amarela nem perde a cor
    float l = max(dot(x, vec3(0.2126, 0.7152, 0.0722)), 1e-6), k = 1.0 - exp(-l);
    vec3 c = mix(1.0 - exp(-x), min(x * (k / l), 1.0), 0.45);
    return pow(max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.10), 0.0), vec3(1.0 / 2.2));
}
`;

// ---------- texturas feitas uma vez ----------
const BAKE_VS = `#version 300 es
in vec2 aPos; out vec2 vUV;
void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const NOISE = `
uint h3(ivec3 p) { uvec3 q = uvec3(p) * uvec3(1597334673u, 3812015801u, 2798796415u); uint n = (q.x ^ q.y ^ q.z) * 1597334673u; n ^= n >> 15u; n *= 2246822519u; return n ^ (n >> 13u); }
float hf(ivec3 p) { return float(h3(p) >> 8u) / 16777215.0; }
float vn(vec3 p) {
    ivec3 i = ivec3(floor(p)); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hf(i), hf(i + ivec3(1,0,0)), f.x), mix(hf(i + ivec3(0,1,0)), hf(i + ivec3(1,1,0)), f.x), f.y),
               mix(mix(hf(i + ivec3(0,0,1)), hf(i + ivec3(1,0,1)), f.x), mix(hf(i + ivec3(0,1,1)), hf(i + ivec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int k = 0; k < 6; k++) { s += a * vn(p); p = p * 2.03 + 17.3; a *= 0.5; } return s; }
`;
// nuvens: repete a cada 16384 m (o mundo). r = cumulus (a altura da nuvem), g = cirros
const CLOUD_FS = `#version 300 es
precision highp float; precision highp int;
in vec2 vUV; out vec4 o;
${NOISE}
float pn(vec2 p, ivec2 n, int s) {   // ruido que se repete a cada n
    ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    ivec2 a = (i % n + n) % n, b = (a + 1) % n;
    return mix(mix(hf(ivec3(a, s)), hf(ivec3(b.x, a.y, s)), f.x), mix(hf(ivec3(a.x, b.y, s)), hf(ivec3(b, s)), f.x), f.y);
}
float pn(vec2 p, int n, int s) { return pn(p, ivec2(n), s); }
float worley(vec2 p, int n, int s) {
    ivec2 i = ivec2(floor(p)); vec2 f = fract(p); float m = 1.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        ivec2 c = ((i + ivec2(x, y)) % n + n) % n;
        vec2 q = vec2(x, y) + vec2(hf(ivec3(c, s)), hf(ivec3(c, s + 1))) - f;
        m = min(m, dot(q, q));
    }
    return 1.0 - sqrt(m);
}
void main() {
    vec2 u = vUV;
    float base = pn(u * 5.0, 5, 1) * 0.42 + pn(u * 11.0, 11, 2) * 0.34 + pn(u * 23.0, 23, 3) * 0.24;
    float puff = worley(u * 22.0, 22, 10) * 0.50 + worley(u * 49.0, 49, 20) * 0.28 + worley(u * 103.0, 103, 30) * 0.14 + worley(u * 211.0, 211, 40) * 0.08;
    float cu = base * 0.62 + puff * 0.38;
    vec2 w = u + vec2(pn(u * 3.0, 3, 60), pn(u * 3.0, 3, 61)) * 0.12;
    float ci = pn(w * vec2(4.0, 4.0), 4, 70) * 0.45;
    ci += pn(vec2(u.x * 8.0, w.y * 64.0), ivec2(8, 64), 72) * 0.25 + pn(vec2(w.x * 24.0, w.y * 120.0), ivec2(24, 120), 73) * 0.2 + pn(w * 60.0, 60, 74) * 0.10;
    o = vec4(cu, ci, 0.0, 1.0);
}`;
// Via Lactea em coordenadas galacticas (u = longitude, centro no meio; v = latitude)
const MILKY_FS = `#version 300 es
precision highp float; precision highp int;
in vec2 vUV; out vec4 o;
${NOISE}
float blob(vec2 p, vec2 c, vec2 r) { vec2 d = (p - c); d.x *= cos(radians(c.y)); d /= r; return exp(-dot(d, d)); }
void main() {
    float l = (vUV.x - 0.5) * 360.0, b = (vUV.y - 0.5) * 180.0;
    float lr = radians(l), br = radians(b);
    vec3 p = vec3(cos(br) * cos(lr), cos(br) * sin(lr), sin(br));
    float n = fbm(p * 5.0), n2 = fbm(p * 16.0 + 40.0), n3 = fbm(p * 48.0 + 9.0);
    float bb = b + (n - 0.5) * 5.0;
    float c2 = exp(-l * l / 4200.0), w = 5.0 + 5.0 * exp(-l * l / 1600.0);
    float disk = exp(-pow(abs(bb) / w, 1.25)) * (0.26 + 0.60 * c2 + 0.12 * exp(-pow((l + 70.0) / 22.0, 2.0)) + 0.14 * exp(-pow((l - 78.0) / 16.0, 2.0)));
    float wide = exp(-abs(b) / 16.0) * (0.06 + 0.10 * c2);
    float bulge = exp(-l * l / 170.0 - (b + 1.0) * (b + 1.0) / 62.0) * 0.75;
    float v = disk * (0.50 + 0.65 * n2 + 0.25 * n3) + wide + bulge * (0.7 + 0.5 * n2);
    v += blob(vec2(l, b), vec2(27.0, -3.0), vec2(5.0, 3.0)) * 0.30 + blob(vec2(l, b), vec2(13.0, -2.0), vec2(5.0, 3.0)) * 0.25;
    // poeira: a fenda escura do Cisne ao Centauro, com ramos
    float b0 = 1.8 + 4.0 * smoothstep(5.0, 45.0, l) * (1.0 - smoothstep(60.0, 90.0, l)) + (n - 0.5) * 9.0;
    float along = smoothstep(-75.0, -25.0, l) * (1.0 - smoothstep(70.0, 100.0, l));
    float dust = exp(-pow((b - b0) / (2.0 + 2.8 * n2), 2.0)) * along * smoothstep(0.30, 0.52, n2 + 0.16);
    dust = max(dust, smoothstep(0.50, 0.66, n2) * exp(-b * b / 90.0) * 0.6);
    dust = max(dust, blob(vec2(l, b), vec2(-57.0, -1.0), vec2(3.0, 2.4)) * 0.95);                        // Saco de Carvao
    dust = max(dust, blob(vec2(l, b), vec2(0.0, 5.5), vec2(7.0, 2.2)) * 0.75 * smoothstep(0.35, 0.6, n2)); // o Cachimbo
    v *= 1.0 - 0.86 * dust;
    float nm = 0.6 + 0.8 * n3;
    v += blob(vec2(l, b), vec2(-79.5, -32.9), vec2(3.2, 2.0)) * 0.55 * nm + blob(vec2(l, b), vec2(-79.5, -32.9), vec2(6.0, 4.0)) * 0.16;  // Grande Nuvem de Magalhaes
    v += blob(vec2(l, b), vec2(-57.2, -44.3), vec2(1.6, 2.2)) * 0.45 * nm;                              // Pequena Nuvem
    v += blob(vec2(l, b), vec2(121.2, -21.6), vec2(1.4, 0.5)) * 0.40;                                   // Andromeda
    v += blob(vec2(l, b), vec2(-72.4, -0.6), vec2(1.3, 1.0)) * 0.60;                                    // Eta Carinae
    o = vec4(clamp(v * 0.72, 0.0, 1.0), clamp(bulge * 0.9 + c2 * 0.35, 0.0, 1.0), 0.0, 1.0);
}`;
// lua vista de frente (norte em cima): mares, crateras com raios
const MOON_FS = `#version 300 es
precision highp float; precision highp int;
in vec2 vUV; out vec4 o;
${NOISE}
void main() {
    vec2 p = (vUV - 0.5) * 2.0;
    float r2 = min(dot(p, p), 1.0);
    vec3 n = vec3(p, sqrt(1.0 - r2));
    vec2 wob = vec2(fbm(n * 5.0), fbm(n * 5.0 + 31.0)) - 0.5;
    const int NM = 13;
    vec4 M[NM] = vec4[NM](vec4(33., -16., .30, .27), vec4(28., 17., .17, .17), vec4(8.5, 31., .23, .19), vec4(17., 59., .13, .13), vec4(-8., 51., .15, .20),
        vec4(-15., 35., .10, .10), vec4(18., -57., .24, .42), vec4(-24., -39., .12, .12), vec4(-21., -17., .20, .16), vec4(-10., -23., .12, .10),
        vec4(57., -2., .42, .06), vec4(13., 4., .08, .07), vec4(7., -31., .16, .10));
    float mare = 0.0;
    for (int k = 0; k < NM; k++) {
        float la = radians(M[k].x), lo = radians(M[k].y);
        vec2 c = vec2(cos(la) * sin(lo), sin(la)), d = (p - c + wob * 0.22) / (M[k].zw * 1.38);
        mare = max(mare, 1.0 - smoothstep(0.50, 1.08, length(d)));
    }
    float a = 0.80 + 0.22 * (fbm(n * 9.0) - 0.5) + 0.20 * (fbm(n * 30.0) - 0.5);
    a = mix(a, 0.42 + 0.16 * (fbm(n * 14.0 + 5.0) - 0.5), mare * 0.92);
    const int NC = 4;
    vec4 C[NC] = vec4[NC](vec4(-43., -11., .035, .75), vec4(10., -20., .035, .24), vec4(8., -38., .020, .16), vec4(24., -47., .022, .12));
    for (int k = 0; k < NC; k++) {
        float la = radians(C[k].x), lo = radians(C[k].y);
        vec2 d = p - vec2(cos(la) * sin(lo), sin(la));
        float dl = length(d), an = atan(d.y, d.x);
        float ray = smoothstep(0.50, 0.75, vn(vec3(an * 5.0, 3.0, float(k) * 7.0)) * 0.7 + vn(vec3(an * 13.0, dl * 4.0, float(k) * 3.0)) * 0.4) * exp(-dl / (C[k].w * 0.45));
        a += 0.30 * ray + 0.34 * (1.0 - smoothstep(C[k].z * 0.5, C[k].z * 1.3, dl));
    }
    o = vec4(clamp(a, 0.0, 1.0), 0.0, 0.0, 1.0);
}`;

// ---------- pontos: estrelas, planetas, satelites, luzes de jato ----------
const CAM = `
uniform vec3 uCamF, uCamR, uCamU;
uniform float uTanX, uHW;
vec3 toCam(vec3 w) { return vec3(dot(w, uCamR), dot(w, uCamU), dot(w, uCamF)); }
vec4 clipC(vec3 c) { return vec4(c.x / uTanX, c.y / (uTanX * uHW), 0.0, c.z); }
`;
// o que aparece depende da luz: magnitude limite pelo brilho do ceu naquela direcao (Schaefer)
const STAR_VS = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location = 0) in vec4 aD;   // direcao e magnitude
layout(location = 1) in vec4 aC;   // cor e cintilacao
${SKY_GLSL}${CAM}
uniform mat3 uM; uniform float uRefr, uExpo, uAdapt, uAlt, uPx, uTime;
uniform sampler2D uG, uA; uniform vec2 uGSize, uASize;
out vec3 vC;
void main() {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; vC = vec3(0.0);
    vec3 d = uM * aD.xyz;
    if (d.z < -0.06) return;
    if (uRefr > 0.5) {   // o ar levanta os astros perto do horizonte
        float h = degrees(asin(clamp(d.z, -1.0, 1.0)));
        d.z += radians(1.02 / tan(radians(h + 10.3 / (max(h, -1.0) + 5.11))) / 60.0) * (h > -1.0 ? 1.0 : 0.0);
        d = normalize(d);
    }
    if (d.z < -sin(uDip)) return;
    vec3 c = toCam(d);
    if (c.z < 0.05) return;
    vec2 ndc = vec2(c.x / (c.z * uTanX), c.y / (c.z * uTanX * uHW));
    if (abs(ndc.x) > 1.02 || abs(ndc.y) > 1.02) return;
    vec2 uv = clamp(ndc * 0.5 + 0.5, 0.0, 0.9999);
    vec4 g = texelFetch(uG, ivec2(uv * uGSize), 0);
    if (g.y > 1.5) return;
    if (texelFetch(uA, ivec2(uv * uASize), 0).w > 0.0) return;
    float sz = max(d.z + uDip, 0.0), X = 1.0 / (sz + 0.025 * exp(-11.0 * sz));
    float ext = 0.17 * X * uAlt;
    float L = max(dot(skyRad(d), vec3(0.2126, 0.7152, 0.0722)) / uExpo * 128000.0, 1e-6);
    float Bs = 12.58 - 1.0857 * log(L);
    float lim = 7.93 - 2.1715 * log(pow(10.0, 4.316 - Bs / 5.0) + 1.0) - uAdapt;
    float dm = lim - aD.w - ext;
    if (dm < -0.2) return;
    float amp = 0.14 * pow(10.0, 0.245 * dm) * smoothstep(-0.2, 0.8, dm) * (1.0 - g.w);
    float ph = fract(dot(aD.xyz, vec3(91.7, 47.3, 73.1))) * 6.283;
    amp *= 1.0 + aC.w * min(X, 7.0) * 0.11 * (sin(uTime * (7.0 + ph) + ph * 9.0) + sin(uTime * (13.0 - ph) + ph * 4.0));
    if (amp < 0.012) return;
    vC = aC.rgb * exp(-vec3(0.015, 0.04, 0.10) * (X - 1.0) * uAlt) * min(amp, 6.0);
    gl_Position = vec4(ndc, 0.0, 1.0);
    gl_PointSize = clamp(uPx * (1.0 + 0.55 * log(1.0 + amp)), 2.0, 14.0);
}`;
const STAR_FS = `#version 300 es
precision highp float;
in vec3 vC; out vec4 o;
void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0) discard;
    o = vec4(vC * (exp(-r * 4.5) - 0.011), 0.0);
}`;

// ---------- sol e lua ----------
const DISC_VS = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location = 0) in vec2 aPos;
${CAM}
uniform vec3 uDir, uUp; uniform float uSize, uAng;   // uSize: tangente do raio do quadro; uAng: raio do disco
uniform sampler2D uG, uA; uniform vec2 uGSize, uASize;
out vec2 vP; out vec3 vD; out float vVis;
void main() {
    vec3 s = normalize(cross(uDir, uUp)), t = cross(s, uDir);
    vP = aPos * uSize;
    vec3 w = uDir + s * vP.x + t * vP.y;
    vD = w;
    // quanto do disco se ve (para o ofuscamento): 9 pontos no mundo e na cabine
    vVis = 0.0;
    for (int k = 0; k < 9; k++) {
        vec2 q = k == 0 ? vec2(0.0) : 0.8 * vec2(cos(float(k) * 0.7854), sin(float(k) * 0.7854));
        vec3 c = toCam(uDir + (s * q.x + t * q.y) * uAng);
        if (c.z < 0.05) continue;
        vec2 uv = vec2(c.x / (c.z * uTanX), c.y / (c.z * uTanX * uHW)) * 0.5 + 0.5;
        if (any(lessThan(uv, vec2(-0.04))) || any(greaterThan(uv, vec2(1.04)))) continue;
        uv = clamp(uv, 0.0, 0.9999);
        vec4 g = texelFetch(uG, ivec2(uv * uGSize), 0);
        if (g.y > 1.5 || texelFetch(uA, ivec2(uv * uASize), 0).w > 0.0) continue;
        vVis += (1.0 - g.w) / 9.0;
    }
    gl_Position = clipC(toCam(w));
}`;
const DISC_FS = `#version 300 es
precision highp float; precision highp sampler2D;
${SKY_GLSL}
in vec2 vP; in vec3 vD; in float vVis;
uniform sampler2D uG, uA, uMoonTex; uniform vec2 uGS, uOrigin;
uniform vec3 uDir, uUp, uTint, uSunM; uniform float uAng, uFlat, uExpo, uIsMoon, uPhase, uPixA;
out vec4 o;
void main() {
    vec2 px = gl_FragCoord.xy - uOrigin;
    vec4 g = texelFetch(uG, ivec2(px * uGS), 0);
    float cab = texelFetch(uA, ivec2(px), 0).w > 0.0 ? 1.0 : 0.0;
    float open = g.y > 1.5 || cab > 0.5 ? 0.0 : 1.0 - g.w;
    vec3 d = normalize(vD);
    open *= smoothstep(-uDip - 0.0006, -uDip + 0.0006, d.z);
    vec2 q = vec2(vP.x, vP.y / uFlat) / uAng;
    float r = length(q), aa = uPixA / uAng;
    float disc = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
    if (uIsMoon > 0.5) {
        vec3 col = vec3(0.0);
        if (disc > 0.0) {
            vec2 m = q / max(r, 1.0);
            vec3 f = -normalize(uDir), s = normalize(cross(uDir, uUp)), t = cross(s, uDir);
            vec3 n = normalize(s * m.x + t * m.y + f * sqrt(max(0.0, 1.0 - dot(m, m))));
            float lit = pow(max(dot(n, uSunM), 0.0), 0.6), al = texture(uMoonTex, m * 0.5 + 0.5).r;
            float e = min(uExpo, 48.0);
            vec3 L = al * (0.036 * lit * uTint + vec3(0.00016, 0.00020, 0.00026) * (1.0 - uPhase)) * e;   // luz do sol e luz cinzenta da Terra
            col = skyMap(skyRad(d) + L);
        }
        float k = disc * open;
        float halo = uPhase * vVis * max(max(uTint.r, uTint.g), uTint.b) * smoothstep(400.0, 40000.0, uExpo);
        vec3 gl = (uTint * vec3(0.95, 0.98, 1.0) / max(uTint.r, 0.05)) * halo * (0.26 * exp(-max(r - 1.0, 0.0) * 1.1) + 0.06 * exp(-r * 0.22)) * (1.0 - disc * 0.9);
        gl *= mix(1.0, 0.25, cab) * smoothstep(uPixA * 0.0 + 20.0, 12.0, r);
        o = vec4(col * k + gl, k);
        return;
    }
    float mt = max(max(uTint.r, uTint.g), max(uTint.b, 1e-5));
    vec3 hue = uTint / mt;
    float str = clamp(sqrt(mt) * 1.25, 0.0, 1.0);
    float limb = sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0)));
    vec3 dc = skyMap(skyRad(d) * 0.6 + pow(hue, vec3(0.6)) * (2.2 + 14.0 * mt) * (0.6 + 0.4 * limb));
    float k = disc * open * step(1e-4, mt);
    float rr = length(vP) / uAng;
    vec3 gl = (0.85 * exp(-max(rr - 1.0, 0.0) * 0.9) + 0.30 * exp(-rr * 0.16) + 0.10 * exp(-rr * 0.05)) * hue * str * vVis;
    // raios do ofuscamento, bem de leve
    float an = atan(vP.y, vP.x);
    gl *= 1.0 + 0.10 * sin(an * 6.0 + 0.7) * sin(an * 11.0) * smoothstep(2.0, 8.0, rr);
    gl *= smoothstep(34.0, 14.0, rr) * mix(1.0, 0.30, cab) * (1.0 - 0.55 * str * (1.0 - mt)) ;
    o = vec4(dc * k + gl * (1.0 - k), k);
}`;

// ---------- jatos: rastro (fita) e silhueta ----------
const JET_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aV;    // rastro: s, lado, 0 | corpo: frente (m), lado (m), 1
layout(location = 1) in vec4 aI;    // posicao relativa a camera, rumo x
layout(location = 2) in vec4 aJ;    // rumo y, comprimento, opacidade, indice
${CAM}
uniform float uPixA;
out vec2 vS; out vec3 vD; out float vA; out float vBody; out float vId;
void main() {
    vec2 f = vec2(aI.w, aJ.x), sd = vec2(f.y, -f.x);
    vec3 w = aI.xyz;
    float dist = length(w), px = dist * uPixA;
    vA = aJ.z; vBody = aV.z; vS = aV.xy; vId = aJ.w;
    if (aV.z > 0.5) {
        float k = max(1.0, px * 4.5 / 60.0);
        w.xy += (f * aV.x + sd * aV.y) * k;
    } else {
        float s = aV.x, wd = mix(22.0, 330.0, pow(s, 0.75)), we = max(wd, px * 2.4);
        w.xy -= f * (60.0 + s * aJ.y);
        w.xy += sd * aV.y * we * 0.5;
        w.z -= s * 40.0;
        vA *= wd / we;
    }
    vD = w;
    gl_Position = clipC(toCam(w));
}`;
const JET_FS = `#version 300 es
precision highp float; precision highp sampler2D; precision highp int;
${SKY_GLSL}${NOISE}
in vec2 vS; in vec3 vD; in float vA; in float vBody; in float vId;
uniform sampler2D uG, uA; uniform vec2 uGS, uOrigin; uniform vec3 uHi, uAmb;
out vec4 o;
void main() {
    vec2 px = gl_FragCoord.xy - uOrigin;
    vec4 g = texelFetch(uG, ivec2(px * uGS), 0);
    if (g.y > 1.5 || texelFetch(uA, ivec2(px), 0).w > 0.0) discard;
    vec3 d = normalize(vD), bg = skyRad(d);
    float mu = max(dot(d, uSunDir), 0.0), a;
    vec3 L;
    float low = smoothstep(0.02, 0.16, d.z + uDip);   // perto do horizonte a bruma come
    if (vBody > 0.5) {
        L = bg * 0.35 + uHi * 0.05 + uAmb * 0.10;
        a = 0.85 * vA;
    } else {
        float s = vS.x, e = 1.0 - vS.y * vS.y, n = vn(vec3(s * 90.0, vS.y * 1.6, vId * 7.0)) * 0.6 + vn(vec3(s * 300.0, vS.y * 3.0, vId * 3.0)) * 0.4;
        a = vA * e * smoothstep(0.0, 0.008, s) * pow(1.0 - s, 0.8) * mix(1.0, smoothstep(0.15, 0.75, n), smoothstep(0.02, 0.5, s)) * mix(0.95, 0.45, s);
        L = bg * 0.6 + uHi * (0.10 + 0.22 * pow(mu, 6.0)) + uAmb * 0.35;
    }
    a *= low * (1.0 - g.w);
    o = vec4(skyMap(L) * a, a);
}`;

const G = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.4448296300, 0.7469822445], [-0.8676661490, -0.1980763734, 0.4559837762]];   // equatorial -> galactico

function bvColor(bv) {   // cor da estrela pelo indice B-V, um pouco desbotada como o olho ve
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)) / 100;
  const cl = (x) => Math.min(255, Math.max(0, x)) / 255;
  const r = t <= 66 ? 1 : cl(329.7 * Math.pow(t - 60, -0.1332));
  const g = t <= 66 ? cl(99.47 * Math.log(t) - 161.1) : cl(288.1 * Math.pow(t - 60, -0.0755));
  const b = t >= 66 ? 1 : t <= 19 ? 0 : cl(138.5 * Math.log(t - 10) - 305.0);
  const m = Math.max(r, g, b);
  return [r, g, b].map((v) => 0.25 + 0.75 * (v / m));
}

export class Ceu {
  constructor(gl, compile) {
    this.gl = gl;
    this.pStar = compile(STAR_VS, STAR_FS);
    this.pDisc = compile(DISC_VS, DISC_FS);
    this.pJet = compile(JET_VS, JET_FS);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.cloudTex = this.bake(compile(BAKE_VS, CLOUD_FS), 1024, 1024, gl.RG8, gl.REPEAT, gl.REPEAT);
    this.milkyTex = this.bake(compile(BAKE_VS, MILKY_FS), 1024, 512, gl.RG8, gl.REPEAT, gl.CLAMP_TO_EDGE);
    this.moonTex = this.bake(compile(BAKE_VS, MOON_FS), 256, 256, gl.R8, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
    // tabela do ceu
    this.lut = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, NA, NE * 2);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    // pontos
    const vao = (buf, dyn) => {
      const a = gl.createVertexArray();
      gl.bindVertexArray(a);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let k = 0; k < 2; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 32, k * 16); }
      gl.bindVertexArray(null);
      return a;
    };
    this.starBuf = gl.createBuffer(); this.starVao = vao(this.starBuf); this.nStars = 0; this.mags = [];
    this.ptBuf = gl.createBuffer(); this.ptVao = vao(this.ptBuf);
    this.discVao = gl.createVertexArray();
    gl.bindVertexArray(this.discVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // jato: fita do rastro + silhueta (fuselagem, asas, cauda), uma malha so, instanciada
    const v = [], seg = 40;
    for (let i = 0; i < seg; i++) {
      const a = i / seg, b = (i + 1) / seg;
      v.push(a, -1, 0, a, 1, 0, b, -1, 0, b, -1, 0, a, 1, 0, b, 1, 0);
    }
    const tri = (...p) => { for (const q of p) v.push(q[0], q[1], 1); };
    tri([32, 0], [26, 2.7], [26, -2.7]); tri([26, 2.7], [-30, 1.2], [26, -2.7]); tri([26, -2.7], [-30, 1.2], [-30, -1.2]);
    for (const s of [1, -1]) {
      tri([8, 2 * s], [-4, 2 * s], [-13, 29 * s]); tri([8, 2 * s], [-13, 29 * s], [-10, 30 * s]);
      tri([-22, 1 * s], [-29, 1 * s], [-33, 10 * s]);
    }
    this.jetN = v.length / 3;
    const jb = gl.createBuffer();
    this.jetBuf = gl.createBuffer();
    this.jetVao = gl.createVertexArray();
    gl.bindVertexArray(this.jetVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, jb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.jetBuf);
    for (const k of [1, 2]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 32, (k - 1) * 16); gl.vertexAttribDivisor(k, 1); }
    gl.bindVertexArray(null);
    this.C = null;
    fetch('./estrelas.bin').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))).then((b) => this.loadStars(b)).catch((e) => console.warn('ceu: sem estrelas', e));
  }

  bake(prog, w, h, fmt, ws, wt) {
    const gl = this.gl, t = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(w, h))), fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, ws);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wt);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb); gl.deleteProgram(prog);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }

  loadStars(b) {   // formato em tools/estrelas.py
    const gl = this.gl, dv = new DataView(b), n = Math.floor(b.byteLength / 6), d = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) {
      const ra = dv.getUint16(i * 6, true) / 65536 * 2 * Math.PI, dec = dv.getInt16(i * 6 + 2, true) / 32767 * Math.PI / 2;
      const mag = dv.getUint8(i * 6 + 4) / 25 - 2, c = bvColor(dv.getUint8(i * 6 + 5) / 80 - 0.5);
      d.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec), mag, c[0], c[1], c[2], 1], i * 8);
      this.mags.push(mag);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    this.nStars = n;
  }

  // uma vez por quadro, antes da cena: tabela nova e matrizes
  update(w) {
    const gl = this.gl, C = this.C = new Float32Array(w.memory.buffer, w.voo_ceu(), LEN);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NA, NE * 2, gl.RGBA, gl.FLOAT, new Float32Array(w.memory.buffer, w.voo_ceu_lut(), NA * NE * 8));
    // equatorial -> mundo (colunas), e mundo -> galactico
    const E = [0, 1, 2].map((i) => [C[16 + i * 3], C[17 + i * 3], C[18 + i * 3]]);
    this.Meq = new Float32Array(9); this.Mgal = new Float32Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      this.Meq[c * 3 + r] = E[r][c];
      this.Mgal[c * 3 + r] = G[r][0] * E[c][0] + G[r][1] * E[c][1] + G[r][2] * E[c][2];
    }
    this.pole = [E[0][2], E[1][2], E[2][2]];
  }
  tex(p, name, unit, t) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u[name], unit);
  }
  skyUniforms(p, unit) {
    const gl = this.gl, C = this.C, u = p.u;
    this.tex(p, 'uSkyLut', unit, this.lut);
    gl.uniform3f(u.uSunDir, C[0], C[1], C[2]);
    gl.uniform3f(u.uMoonDir, C[4], C[5], C[6]);
    gl.uniform1f(u.uDip, C[11]);
    gl.uniform1f(u.uMoonOn, C[33]);
  }
  // uniforms da cena (shaders.js)
  sceneUniforms(p, unit) {
    const gl = this.gl, C = this.C, u = p.u;
    this.skyUniforms(p, unit);
    this.tex(p, 'uCloudTex', unit + 1, this.cloudTex);
    this.tex(p, 'uMilky', unit + 2, this.milkyTex);
    gl.uniform3f(u.uCloudE, C[8], C[9], C[10]);
    gl.uniform3f(u.uSkyAmb, C[12], C[13], C[14]);
    gl.uniform3f(u.uHiE, C[25], C[26], C[27]);
    gl.uniformMatrix3fv(u.uGal, false, this.Mgal);
    gl.uniform1f(u.uMilkyK, 9e-9 * C[7]);   // brilho da Via Lactea ja na exposicao: some sozinha no crepusculo e no luar
    gl.uniform1f(u.uDark, C[15]);
  }

  // astros por cima do mundo; t: { g, gw, gh } G-buffer, { a, aw, ah } cabine; tela W x H com origem oy
  draw(I, time, W, H, oy, t) {
    const gl = this.gl, C = this.C;
    if (!C) return;
    const pixA = 2 * I[12] / W;
    const common = (p) => {
      const u = p.u;
      gl.useProgram(p);
      this.skyUniforms(p, 0);
      this.tex(p, 'uG', 1, t.g); this.tex(p, 'uA', 2, t.a);
      gl.uniform2f(u.uGSize, t.gw, t.gh); gl.uniform2f(u.uASize, t.aw, t.ah);
      gl.uniform2f(u.uGS, t.gw / W, t.gh / H); gl.uniform2f(u.uOrigin, 0, oy);
      gl.uniform3f(u.uCamF, I[3], I[4], I[5]); gl.uniform3f(u.uCamR, I[6], I[7], I[8]); gl.uniform3f(u.uCamU, I[9], I[10], I[11]);
      gl.uniform1f(u.uTanX, I[12]); gl.uniform1f(u.uHW, H / W);
      gl.uniform1f(u.uExpo, C[7]); gl.uniform1f(u.uPixA, pixA);
    };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // estrelas (so ate a magnitude que pode aparecer) e pontos moveis
    let p = this.pStar;
    common(p);
    gl.uniform1f(p.u.uAdapt, C[32]);
    gl.uniform1f(p.u.uAlt, Math.exp(-I[2] / 8000));
    gl.uniform1f(p.u.uTime, time % 1000);
    gl.uniform1f(p.u.uPx, Math.max(3, H / 250));
    const alt = Math.asin(C[2]) * 57.3;   // altura do sol
    if (alt < 1 && this.nStars) {
      const lim = alt < -12 ? 7 : alt < -6 ? 4.5 : 1.5;
      let n = this.nStars;
      if (this.mags[n - 1] > lim) { let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (this.mags[m] <= lim) a = m + 1; else b = m; } n = a; }
      gl.uniformMatrix3fv(p.u.uM, false, this.Meq);
      gl.uniform1f(p.u.uRefr, 1);
      gl.bindVertexArray(this.starVao);
      gl.drawArrays(gl.POINTS, 0, n);
    }
    const npt = C[40] | 0;
    if (npt > 0) {
      gl.uniformMatrix3fv(p.u.uM, false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
      gl.uniform1f(p.u.uRefr, 0);
      gl.bindVertexArray(this.ptVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuf);
      gl.bufferData(gl.ARRAY_BUFFER, C.subarray(HEAD, HEAD + npt * PT_F), gl.STREAM_DRAW);
      gl.drawArrays(gl.POINTS, 0, npt);
    }
    // sol e lua
    p = this.pDisc;
    common(p);
    this.tex(p, 'uMoonTex', 3, this.moonTex);
    gl.bindVertexArray(this.discVao);
    const disc = (dir, up, ang, size, tint, moon, flat) => {
      const u = p.u;
      gl.uniform3fv(u.uDir, dir); gl.uniform3fv(u.uUp, up);
      gl.uniform1f(u.uAng, ang); gl.uniform1f(u.uSize, size); gl.uniform1f(u.uFlat, flat);
      gl.uniform3fv(u.uTint, tint); gl.uniform1f(u.uIsMoon, moon);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const flat = (z) => 1 - 0.17 * Math.exp(-Math.max(z, 0) * 22);   // achatados perto do horizonte
    const sun = C.slice(0, 3), moon = C.slice(4, 7), dip = Math.sin(C[11]), rs = 0.00466 * DISC, rm = C[29] * DISC;
    const front = (d) => d[0] * I[3] + d[1] * I[4] + d[2] * I[5] > 0.05;
    if (sun[2] > -dip - rs && front(sun)) disc(sun, [0, 0, 1], rs, rs * 34, C.slice(34, 37), 0, flat(sun[2]));
    if (moon[2] > -dip - rm && front(moon)) {
      gl.uniform3f(p.u.uSunM, C[42], C[43], C[44]);
      gl.uniform1f(p.u.uPhase, C[3]);
      disc(moon, this.pole, rm, rm * 20, C.slice(37, 40), 1, 1);
    }
    // jatos
    const nj = C[41] | 0;
    if (nj > 0) {
      p = this.pJet;
      common(p);
      gl.uniform3f(p.u.uHi, C[25], C[26], C[27]);
      gl.uniform3f(p.u.uAmb, C[12], C[13], C[14]);
      gl.bindVertexArray(this.jetVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.jetBuf);
      const o = HEAD + MAXPT * PT_F;
      gl.bufferData(gl.ARRAY_BUFFER, C.subarray(o, o + nj * JET_F), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.jetN, nj);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
