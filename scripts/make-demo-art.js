// Generates original cartoon "sea glass animal" SVGs used by the demo data (public/demo/*.svg).
const fs = require('fs');
const path = require('path');

const COLORS = { amber: '#F4B860', coral: '#F58F7A', sky: '#7CC6E6', mint: '#8FD6A4', lilac: '#BFA3E6', rose: '#F2A1BE', blue: '#6FA8E8', lemon: '#F7DC7C' };
const DARK = { amber: '#D98E2B', coral: '#D9604A', sky: '#3E9CC7', mint: '#4FB06A', lilac: '#8E6CCB', rose: '#D9608A', blue: '#3F78C8', lemon: '#D8B93C' };

const face = (x, y, s = 1) => `
  <circle cx="${x - 36 * s}" cy="${y}" r="${9 * s}" fill="#1F2933"/><circle cx="${x + 36 * s}" cy="${y}" r="${9 * s}" fill="#1F2933"/>
  <circle cx="${x - 33 * s}" cy="${y - 3 * s}" r="${3 * s}" fill="#fff"/><circle cx="${x + 39 * s}" cy="${y - 3 * s}" r="${3 * s}" fill="#fff"/>
  <ellipse cx="${x - 58 * s}" cy="${y + 20 * s}" rx="${13 * s}" ry="${8 * s}" fill="#FF9DB0" opacity=".7"/><ellipse cx="${x + 58 * s}" cy="${y + 20 * s}" rx="${13 * s}" ry="${8 * s}" fill="#FF9DB0" opacity=".7"/>
  <path d="M${x - 10 * s} ${y + 16 * s} q${10 * s} ${9 * s} ${20 * s} 0" stroke="#1F2933" stroke-width="${3 * s}" fill="none" stroke-linecap="round"/>`;

const shapes = {
  fish: (c, d) => `<path d="M560 420 L690 330 L690 510 Z" fill="${d}"/><path d="M360 300 Q420 220 520 300 Z" fill="${d}"/>
    <ellipse cx="420" cy="420" rx="190" ry="135" fill="${c}"/>${face(360, 410)}<path d="M470 340 q30 70 0 140" stroke="${d}" stroke-width="8" fill="none" opacity=".5"/>`,
  jellyfish: (c, d) => `${[330, 380, 430, 480].map((x, i) => `<path d="M${x} 470 q${i % 2 ? 24 : -24} 50 0 100 t0 100" stroke="${d}" stroke-width="14" fill="none" stroke-linecap="round"/>`).join('')}
    <path d="M220 470 Q220 210 400 210 Q580 210 580 470 Z" fill="${c}"/>${face(400, 380, 1.1)}`,
  crab: (c, d) => `${[-1, 1].map((k) => `<circle cx="${400 + k * 230}" cy="330" r="60" fill="${d}"/><path d="M${400 + k * 140} 430 L${400 + k * 230} 330" stroke="${d}" stroke-width="22" stroke-linecap="round"/>
      ${[0, 1, 2].map((i) => `<path d="M${400 + k * 150} ${470 + i * 28} l${k * 90} ${30 + i * 14}" stroke="${d}" stroke-width="14" stroke-linecap="round"/>`).join('')}`).join('')}
    <ellipse cx="400" cy="450" rx="175" ry="120" fill="${c}"/>${face(400, 440)}`,
  turtle: (c, d) => `<circle cx="640" cy="440" r="58" fill="${d}"/><circle cx="660" cy="428" r="9" fill="#1F2933"/>
    ${[250, 500].map((x) => `<ellipse cx="${x}" cy="580" rx="48" ry="36" fill="${d}"/>`).join('')}
    <path d="M200 520 Q200 260 400 260 Q600 260 600 520 Z" fill="${c}"/><path d="M300 330 l50 70 -50 70 M500 330 l-50 70 50 70 M350 400 h100" stroke="${d}" stroke-width="9" fill="none" opacity=".5"/>${face(560, 470, .8)}`,
  whale: (c, d) => `<path d="M350 250 q-20 -70 20 -90 M350 250 q20 -70 -20 -90" stroke="#9AD6EE" stroke-width="10" fill="none" stroke-linecap="round"/>
    <path d="M580 430 Q690 380 700 300 Q640 380 600 400 Z" fill="${d}"/><ellipse cx="400" cy="440" rx="230" ry="160" fill="${c}"/>
    <path d="M200 500 Q400 600 600 500 Q400 540 200 500 Z" fill="#fff" opacity=".45"/>${face(300, 420, .9)}`,
  starfish: (c, d) => `<polygon points="400,170 462,330 640,340 500,450 548,620 400,520 252,620 300,450 160,340 338,330" fill="${c}" stroke="${c}" stroke-width="26" stroke-linejoin="round"/>
    ${[[400, 280], [340, 380], [460, 380], [400, 450]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${d}" opacity=".6"/>`).join('')}${face(400, 400, .9)}`,
};

function svg(kind, color) {
  const c = COLORS[color], d = DARK[color];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" role="img" aria-label="${kind}">
<defs><radialGradient id="g" cx="32%" cy="28%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
<filter id="f"><feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .22 0"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>
<rect width="800" height="800" fill="#FBF7EF"/><rect x="28" y="28" width="744" height="744" rx="22" fill="none" stroke="#E6DCC8" stroke-width="3"/>
<ellipse cx="400" cy="660" rx="230" ry="26" fill="#000" opacity=".08"/>
<g>${shapes[kind](c, d)}</g>
<g style="mix-blend-mode:screen"><rect width="800" height="800" fill="url(#g)" opacity=".6"/></g>
<text x="400" y="735" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#9A8C74">SiamCraft · ตัวอย่าง</text></svg>`;
}

const out = path.join(__dirname, '..', 'public', 'demo');
const combos = [['fish', 'sky'], ['fish', 'coral'], ['jellyfish', 'rose'], ['jellyfish', 'lilac'], ['crab', 'coral'], ['turtle', 'mint'], ['whale', 'blue'], ['starfish', 'amber'], ['starfish', 'lemon'], ['crab', 'amber'], ['turtle', 'lemon'], ['whale', 'sky']];
for (const [k, c] of combos) fs.writeFileSync(path.join(out, `${k}-${c}.svg`), svg(k, c));
console.log('wrote', combos.length, 'files');
