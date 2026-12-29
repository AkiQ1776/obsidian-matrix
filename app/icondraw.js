// Obsidian's icon, drawn in code (no image tools needed). draw() runs inside a page, so it is
// shipped to the renderer as a string. Spec: { size, colors: [accent, glow, stone]?, base?, badge? }.
// - Without base: a volcanic-glass gem, its rim and glow tinted by colors. A stone colour
//   makes the glass itself that colour (the default is red obsidian); without one it stays dark.
// - With base (a data: URL of an icon): that icon, plus an optional red count bubble.
async function draw(spec) {
  const c = document.createElement('canvas');
  c.width = c.height = spec.size;
  const g = c.getContext('2d');
  if (spec.base) {
    const img = new Image();
    img.src = spec.base;
    await img.decode();
    g.drawImage(img, 0, 0, spec.size, spec.size);
  } else {
    const [accent, glow, stone] = spec.colors || ['#ff2d2d', '#a80f14', '#c4161c'];
    g.scale(spec.size / 1024, spec.size / 1024);
    // Rounded dark tile
    const tile = new Path2D();
    tile.roundRect(32, 32, 960, 960, 210);
    const bg = g.createLinearGradient(0, 0, 0, 1024);
    bg.addColorStop(0, stone ? '#161616' : '#1d1a22'); bg.addColorStop(1, stone ? '#050505' : '#09080c');
    g.fillStyle = bg; g.fill(tile);
    // Glow behind the gem
    const halo = g.createRadialGradient(512, 560, 40, 512, 560, 460);
    halo.addColorStop(0, glow + 'aa'); halo.addColorStop(1, glow + '00');
    g.fillStyle = halo; g.fill(tile);
    // Gem outline (a long hexagonal crystal) and its facets
    const P = { top: [512, 150], ul: [300, 330], ur: [724, 330], ll: [330, 740], lr: [694, 740], bot: [512, 880], mid: [512, 470] };
    const poly = (pts, fill) => {
      g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p); g.closePath();
      g.fillStyle = fill; g.fill();
    };
    const shade = (a, b) => { const r = g.createLinearGradient(0, 150, 0, 880); r.addColorStop(0, a); r.addColorStop(1, b); return r; };
    const lit = k => '#' + [1, 3, 5].map(i => Math.round(parseInt(stone.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
    const facet = (a, b, ka, kb) => stone ? shade(lit(ka), lit(kb)) : shade(a, b);
    poly([P.top, P.ul, P.mid], facet('#4a4553', '#1c1a22', 1, .3));
    poly([P.top, P.ur, P.mid], facet('#2c2933', '#0e0d12', .66, .16));
    poly([P.ul, P.mid, P.ll], facet('#25222c', '#0d0c11', .7, .2));
    poly([P.ur, P.mid, P.lr], facet('#17151b', '#050507', .42, .09));
    poly([P.ll, P.mid, P.lr, P.bot], facet('#1c1a21', '#060608', .6, .16));
    // Glass glints: light edges on the lit side, the accent on the lower rim
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 9;
    g.beginPath(); g.moveTo(...P.ul); g.lineTo(...P.top); g.lineTo(...P.mid); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(...P.ul); g.lineTo(...P.mid); g.lineTo(...P.ll); g.stroke();
    g.strokeStyle = accent; g.lineWidth = 12; g.shadowColor = accent; g.shadowBlur = 36;
    g.beginPath(); g.moveTo(...P.ll); g.lineTo(...P.bot); g.lineTo(...P.lr); g.lineTo(...P.ur); g.stroke();
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,255,255,.1)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(...P.ul); g.lineTo(...P.ll); g.lineTo(...P.lr); g.lineTo(...P.ur); g.lineTo(...P.top); g.lineTo(...P.ul); g.stroke();
    // Small sparkle
    g.fillStyle = 'rgba(255,255,255,.8)';
    g.fill(new Path2D('M 400,260 C 404,285 410,291 435,295 C 410,299 404,305 400,330 C 396,305 390,299 365,295 C 390,291 396,285 400,260 Z'));
  }
  if (spec.badge !== undefined) {
    const s = spec.size / 64;
    g.fillStyle = '#e5484d';
    g.beginPath(); g.arc(44 * s, 20 * s, 19 * s, 0, Math.PI * 2); g.fill();
    if (spec.badge) {
      g.fillStyle = '#fff';
      g.font = `bold ${({ 1: 26, 2: 21 }[spec.badge.length] || 15) * s}px sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(spec.badge, 44 * s, 21 * s);
    }
  }
  return c.toDataURL('image/png');
}
module.exports = { DRAW: draw.toString() };
