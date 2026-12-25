// RajutRute logo, in one colour (TfB green) and pure white only: a route of three straight vertical lines joined by half circles (down on the left, up in the centre,
// down on the right), and a knitting needle from top left to bottom right that goes over, under, over the route.
const fs = require('fs');
const GREEN = process.argv[2] || '#00A64F'; // Transport for Bandung green (--tfb-green in Kawal BRT and transportforbandung.github.io)
const VW = 240, VH = 180; // 4:3
const X = [60, 120, 180], R = 30, TOP = 10, BOT = 170;
const route = `M ${X[0]},${TOP} L ${X[0]},${BOT - R} A ${R},${R} 0 0 0 ${X[1]},${BOT - R} L ${X[1]},${TOP + R} A ${R},${R} 0 0 1 ${X[2]},${TOP + R} L ${X[2]},${BOT}`;
const N0 = [36, 12], N1 = [204, 170]; // about 43 degrees
const u = [N1[0] - N0[0], N1[1] - N0[1]], L = Math.hypot(...u), e = [u[0] / L, u[1] / L], n = [-e[1], e[0]];
const yAt = (x) => N0[1] + (u[1] * (x - N0[0])) / u[0];
const at = (d, w) => [N0[0] + e[0] * d + n[0] * w, N0[1] + e[1] * d + n[1] * w].map((v) => v.toFixed(2)).join(',');
const W = 3.2, TIP = 24;
const needle = `M ${at(0, W)} L ${at(L - TIP, W)} L ${at(L, 0)} L ${at(L - TIP, -W)} L ${at(0, -W)} Z`;
const knob = at(-3, 0).split(',');
// the centre line passes over the needle: a short straight piece; the halo is shorter so no seam shows
const c = yAt(X[1]);
const piece = (r) => `M ${X[1]},${(c + r).toFixed(2)} L ${X[1]},${(c - r).toFixed(2)}`;
const svg = (bg, fg = GREEN, w = 400, h = 300) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="${w}" height="${h}" role="img" aria-label="RajutRute">
  <title>RajutRute</title>
  <rect width="${VW}" height="${VH}" fill="${bg}"/>
  <path d="${route}" fill="none" stroke="${fg}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${needle}" fill="${fg}" stroke="${bg}" stroke-width="3" paint-order="stroke"/>
  <circle cx="${knob[0]}" cy="${knob[1]}" r="6.5" fill="${fg}" stroke="${bg}" stroke-width="3" paint-order="stroke"/>
  <path d="${piece(17)}" fill="none" stroke="${bg}" stroke-width="20"/>
  <path d="${piece(22)}" fill="none" stroke="${fg}" stroke-width="14"/>
</svg>
`;
const out = process.argv[3] || '.';
fs.writeFileSync(`${out}/rajutrute-logo.svg`, svg('#FFFFFF'));
fs.writeFileSync(`${out}/rajutrute-logo-white.svg`, svg(GREEN, '#FFFFFF'));
if (out === '.') fs.writeFileSync('preview.html', `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#eee">
<div style="display:flex;gap:24px;align-items:flex-start">${svg('#FFFFFF')}${svg(GREEN, '#FFFFFF')}
<div style="display:flex;flex-direction:column;gap:12px">${svg('#FFFFFF', GREEN, 120, 90)}${svg('#FFFFFF', GREEN, 48, 36)}</div></div></body></html>`);
