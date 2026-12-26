// Cartoon card faces, drawn as SVG (our own art): warm palette, flat shapes, dark-brown outlines.
// CardArt.url(suit, value) -> data: URL of a face (cached), CardArt.backUrl() -> the back.
// Card space: 100 x 165 (the cards' 1.65 proportions). Suit symbols are drawn in a 100-unit box around (0, 0)
// and placed with sym(); every number card has its own layout and small decorations, every face card
// (8 fante, 9 cavallo, 10 re) its own character.
(function () {
  const INK = '#4a2e22', CREAM = '#fff4e0', FRAME = '#e8cda3', SKIN = '#f6c9a0', CHEEK = '#ec8f6a';
  const C = {
    mustard: '#f2b33d', gold: '#e3a23a', light: '#ffd98e', tomato: '#c8412e', terra: '#d9653b', olive: '#6e7f2e',
    leaf: '#93a446', teal: '#2f6f7a', sky: '#7fb3b0', plum: '#8e3b5c', wood: '#b5713f', dark: '#7a4228',
    steel: '#efe8d8', peach: '#f3d6ae', rose: '#e9967a', cream: CREAM, brown: '#5e3a26', grey: '#b9ada0',
  };
  const ACCENT = { denari: '#d4821c', coppe: C.tomato, spade: C.teal, bastoni: C.olive };
  const SW = 1.6;                                   // outline width, card units

  // ── Suit symbols (100-unit box, centre at 0,0) ──
  const EYES = `<circle cx="-12" cy="-6" r="4.5" fill="${INK}" stroke="none"/><circle cx="12" cy="-6" r="4.5" fill="${INK}" stroke="none"/>`;
  const COIN_FACES = [
    EYES + `<path d="M-13,8 Q0,21 13,8" fill="none"/>`,                                                       // smile
    `<path d="M-17,-5 Q-12,-11 -7,-5" fill="none"/><circle cx="12" cy="-6" r="4.5" fill="${INK}" stroke="none"/><path d="M-13,8 Q0,21 13,8" fill="none"/>`, // wink
    EYES + `<path d="M-13,6 H13 Q13,20 0,20 Q-13,20 -13,6 Z" fill="${C.plum}"/>`,                             // grin
    EYES + `<circle cy="12" r="5" fill="${C.plum}"/>`,                                                        // oh
    `<path d="M-17,-6 Q-12,-1 -7,-6 M7,-6 Q12,-1 17,-6" fill="none"/><path d="M-6,11 Q0,15 6,11" fill="none"/>`, // sleepy
    `<path d="M-17,-4 Q-12,-11 -7,-4 M7,-4 Q12,-11 17,-4" fill="none"/><path d="M-14,6 Q0,24 14,6 Z" fill="${C.plum}"/>`, // laughing
    EYES + `<path d="M-13,8 Q0,19 13,8" fill="none"/><path d="M-3,13 Q0,22 5,14" fill="${C.tomato}"/>`,       // tongue
  ];
  function coin(k) {
    return `<circle r="46" fill="${C.mustard}"/>` +
      `<circle r="34" fill="${C.light}" stroke="${C.gold}" stroke-width="4" stroke-dasharray="7 6"/>` +
      `<circle cx="-21" cy="8" r="5.5" fill="${CHEEK}" opacity="0.55" stroke="none"/><circle cx="21" cy="8" r="5.5" fill="${CHEEK}" opacity="0.55" stroke="none"/>` +
      `<g stroke-width="4.5">${COIN_FACES[k % COIN_FACES.length]}</g>`;
  }
  function cup(k) {
    const dots = k % 2
      ? `<path d="M-22,-8 l5,-6 l5,6 l5,-6 l5,6 l5,-6 l5,6 l5,-6 l5,6" fill="none" stroke="${C.cream}" stroke-width="3.5"/>`
      : `<circle cx="-16" cy="-8" r="3.5" fill="${C.cream}" stroke="none"/><circle cy="-6" r="3.5" fill="${C.cream}" stroke="none"/><circle cx="16" cy="-8" r="3.5" fill="${C.cream}" stroke="none"/>`;
    return `<path d="M-24,46 Q0,26 24,46 Z" fill="${C.tomato}"/>` +
      `<rect x="-6" y="12" width="12" height="24" fill="${C.gold}"/>` +
      `<ellipse cy="24" rx="11" ry="5" fill="${C.gold}"/>` +
      `<path d="M-34,-38 H34 Q36,8 0,14 Q-36,8 -34,-38 Z" fill="${C.tomato}"/>` +
      `<path d="M-32,-24 Q0,-17 32,-24" fill="none" stroke="${C.mustard}" stroke-width="7"/>` + dots +
      `<ellipse cy="-38" rx="34" ry="8" fill="${C.gold}"/><ellipse cy="-38" rx="26" ry="4" fill="${C.dark}" stroke="none"/>`;
  }
  function sword(k) {
    const guard = [C.teal, C.mustard, C.plum, C.terra][k % 4];
    return `<path d="M0,-50 L8,-38 V22 H-8 V-38 Z" fill="${C.steel}"/>` +
      `<path d="M0,-36 V16" stroke="#cfc3a8" stroke-width="3"/>` +
      `<rect x="-5" y="30" width="10" height="13" fill="${C.dark}"/>` +
      `<rect x="-22" y="22" width="44" height="9" rx="4.5" fill="${guard}"/>` +
      `<circle cy="47" r="6" fill="${C.mustard}"/>`;
  }
  function club(k) {
    const flip = k % 2 ? -1 : 1;
    return `<path d="M-7,48 Q-10,10 -17,-22 Q-22,-50 0,-50 Q22,-50 17,-22 Q10,10 7,48 Z" fill="${C.wood}"/>` +
      `<ellipse cx="-6" cy="-24" rx="3" ry="5.5" fill="${C.dark}" stroke="none"/><ellipse cx="6" cy="2" rx="2.5" ry="4.5" fill="${C.dark}" stroke="none"/>` +
      `<path d="M-8,34 H8" stroke="${C.dark}" stroke-width="3"/><path d="M-8,40 H8" stroke="${C.dark}" stroke-width="3"/>` +
      `<g transform="scale(${flip},1)"><path d="M14,-12 Q24,-18 28,-28" fill="none"/>` +
      `<path d="M28,-28 Q42,-32 39,-18 Q30,-14 28,-28 Z" fill="${C.leaf}"/></g>`;
  }
  const SYMBOL = { denari: coin, coppe: cup, spade: sword, bastoni: club };

  // Place a symbol: centre (x, y), height h (card units), rotation (degrees), variant k
  function sym(suit, x, y, h, rot = 0, k = 0) {
    const u = h / 100;
    return `<g transform="translate(${x},${y}) rotate(${rot}) scale(${u})" stroke-width="${(SW / u).toFixed(2)}">${SYMBOL[suit](k)}</g>`;
  }

  // ── Small decorations ──
  const sparkle = (x, y, s, col = C.mustard) =>
    `<path transform="translate(${x},${y}) scale(${s})" d="M0,-5 Q1,-1 5,0 Q1,1 0,5 Q-1,1 -5,0 Q-1,-1 0,-5 Z" fill="${col}" stroke="none"/>`;
  const dot = (x, y, r, col) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="none"/>`;
  const flower = (x, y, s, col) => `<g transform="translate(${x},${y}) scale(${s})" stroke-width="${(1.2 / s).toFixed(2)}">` +
    [0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-5" rx="3.2" ry="5" transform="rotate(${a})" fill="${col}"/>`).join('') +
    `<circle r="2.6" fill="${C.mustard}"/></g>`;
  const heart = (x, y, s, col) => `<path transform="translate(${x},${y}) scale(${s})" d="M0,4 C-6,-1 -6,-6 -3,-7 C-1,-8 0,-6 0,-5 C0,-6 1,-8 3,-7 C6,-6 6,-1 0,4 Z" fill="${col}" stroke-width="${(1.2 / s).toFixed(2)}"/>`;
  const sunburst = (x, y, r, col) => `<g transform="translate(${x},${y})" stroke="none" fill="${col}">` +
    Array.from({ length: 16 }, (_, i) => `<path transform="rotate(${i * 22.5})" d="M-3.2,${-r * 0.45} L0,${-r} L3.2,${-r * 0.45} Z"/>`).join('') + `</g>`;
  const ribbon = (y, col) => `<path d="M14,${y} Q32,${y - 8} 50,${y} Q68,${y + 8} 86,${y}" fill="none" stroke="${col}" stroke-width="3.2" stroke-linecap="round"/>`;
  const wreath = (x, y, r) => {
    let s = '';
    for (let i = 0; i < 9; i++) {
      for (const side of [-1, 1]) {
        const a = (200 - i * 17) * Math.PI / 180, px = x + side * r * Math.cos(a) * -1, py = y + r * Math.sin(a) * -1;
        s += `<ellipse cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" rx="2.6" ry="5.2" transform="rotate(${(side * (i * 17 - 20)).toFixed(0)} ${px.toFixed(1)} ${py.toFixed(1)})" fill="${C.leaf}" stroke-width="1"/>`;
      }
    }
    return s;
  };

  // ── Number cards: one layout per value, per suit family ──
  // Coins and cups stand upright; swords and clubs are long, so they get their own arrangements.
  const ROUND = {
    2: { h: 40, p: [[50, 50], [50, 115]] },
    3: { h: 36, p: [[29, 42], [50, 82.5], [71, 123]] },
    4: { h: 32, p: [[30, 46], [70, 46], [30, 119], [70, 119]] },
    5: { h: 29, p: [[29, 40], [71, 40], [50, 82.5], [29, 125], [71, 125]] },
    6: { h: 28, p: [[30, 40], [70, 40], [30, 82.5], [70, 82.5], [30, 125], [70, 125]] },
    7: { h: 25, p: [[30, 36], [70, 36], [50, 61], [30, 88], [70, 88], [30, 128], [70, 128]] },
  };
  const LONG = {
    2: { h: 104, p: [[50, 82.5, -24], [50, 82.5, 24]] },
    3: { h: 92, p: [[50, 86, -28], [50, 82.5, 0], [50, 86, 28]] },
    4: { h: 60, p: [[32, 50, 0], [68, 50, 0], [32, 115, 0], [68, 115, 0]] },
    5: { h: 52, p: [[30, 46, 0], [70, 46, 0], [50, 82.5, 90], [30, 119, 0], [70, 119, 0]] },
    6: { h: 56, p: [[25, 50, 0], [50, 50, 0], [75, 50, 0], [25, 115, 0], [50, 115, 0], [75, 115, 0]] },
    7: { h: 48, p: [[25, 44, 0], [50, 44, 0], [75, 44, 0], [50, 82.5, 90], [25, 121, 0], [50, 121, 0], [75, 121, 0]] },
  };
  // A little extra per card, so no two look alike
  const DECOR = {
    denari: { 2: () => sparkle(28, 82, 1.4) + sparkle(72, 82, 1.4), 3: () => dot(72, 50, 2.5, C.rose) + dot(28, 115, 2.5, C.rose),
      4: () => flower(50, 82.5, 1.6, C.rose), 5: () => sparkle(50, 58, 1) + sparkle(50, 107, 1), 6: () => '', 7: () => '' },
    coppe: { 2: () => heart(50, 82.5, 1.3, C.rose), 3: () => sparkle(70, 46, 1.2, C.rose) + sparkle(30, 119, 1.2, C.rose),
      4: () => heart(50, 82.5, 1.6, C.tomato), 5: () => dot(50, 58, 2, C.gold) + dot(50, 107, 2, C.gold), 6: () => '', 7: () => '' },
    spade: { 2: () => ribbon(138, C.tomato), 3: () => sparkle(26, 40, 1.3, C.sky) + sparkle(74, 40, 1.3, C.sky),
      4: () => flower(50, 82.5, 1.5, C.sky), 5: () => '', 6: () => dot(50, 82.5, 3, C.tomato), 7: () => '' },
    bastoni: { 2: () => flower(50, 142, 1.3, C.terra), 3: () => flower(22, 132, 1.1, C.rose) + flower(78, 132, 1.1, C.rose),
      4: () => flower(50, 82.5, 1.6, C.terra), 5: () => '', 6: () => dot(50, 82.5, 3, C.terra), 7: () => '' },
  };

  function numberCard(suit, v) {
    if (v === 1) return ace(suit);
    const long = suit === 'spade' || suit === 'bastoni';
    const L = (long ? LONG : ROUND)[v];
    const tilt = suit === 'bastoni' ? [-7, 6, -4, 8, -6, 5, -8] : null;   // clubs lean a little, each its own way
    let s = DECOR[suit][v]();
    L.p.forEach(([x, y, r = 0], i) => { s += sym(suit, x, y, L.h, r + (tilt && r === 0 ? tilt[i] : 0), i + v); });
    return s;
  }

  function ace(suit) {
    switch (suit) {
      case 'denari': return sunburst(50, 82.5, 44, C.peach) + wreath(50, 82.5, 36) + sym('denari', 50, 82.5, 52, 0, 5);
      case 'coppe': return sunburst(50, 80, 44, C.peach) + sparkle(30, 38, 1.6, C.rose) + sparkle(72, 34, 1.2, C.rose) +
        sym('coppe', 50, 86, 70, 0, 1) + heart(50, 79, 2, C.mustard);
      case 'spade': return sunburst(50, 82.5, 46, '#dbe7e2') + sparkle(26, 44, 1.8, C.sky) + sparkle(74, 52, 1.3, C.sky) +
        sparkle(28, 126, 1.2, C.tomato) + sym('spade', 50, 82.5, 128, 0, 0);
      default: return sunburst(50, 82.5, 46, '#e7ebcf') + sym('bastoni', 50, 82.5, 120, 0, 0) +
        flower(78, 42, 1.7, C.rose) + flower(23, 122, 1.5, C.terra);
    }
  }

  // ── Face cards ──
  // A limb with an outline: a thick ink line under a slightly thinner coloured one
  const limb = (x1, y1, x2, y2, w, col) =>
    `<path d="M${x1},${y1} L${x2},${y2}" stroke="${INK}" stroke-width="${w + 2 * SW}" stroke-linecap="round"/>` +
    `<path d="M${x1},${y1} L${x2},${y2}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;

  function head(x, y, o) {                // centre of the head; o: { hair, beard, hat, hatCol, trim, mood }
    let s = '';
    if (o.hair) s += `<path d="M${x - 14},${y + 2} Q${x - 16},${y - 16} ${x},${y - 16} Q${x + 16},${y - 16} ${x + 14},${y + 2} Z" fill="${o.hair}"/>`;
    s += `<circle cx="${x}" cy="${y}" r="13" fill="${SKIN}"/>`;
    s += dot(x - 8, y + 5, 2.8, CHEEK).replace('/>', ' opacity="0.6"/>') + dot(x + 8, y + 5, 2.8, CHEEK).replace('/>', ' opacity="0.6"/>');
    s += o.mood === 'sleepy'
      ? `<path d="M${x - 7},${y - 1} q2,2 4,0 M${x + 3},${y - 1} q2,2 4,0" fill="none" stroke-width="1.3"/>`
      : dot(x - 5, y - 1, 1.7, INK) + dot(x + 5, y - 1, 1.7, INK);
    s += `<path d="M${x},${y + 1} q-2,3 1,4" fill="none" stroke-width="1.1"/>`;
    if (o.beard) {
      s += `<path d="M${x - 12},${y + 2} Q${x - 12},${y + 20} ${x},${y + 22} Q${x + 12},${y + 20} ${x + 12},${y + 2} Q${x},${y + 12} ${x - 12},${y + 2} Z" fill="${o.beard}"/>`;
      s += `<path d="M${x - 7},${y + 8} Q${x},${y + 4} ${x + 7},${y + 8}" fill="none" stroke="${o.beard}" stroke-width="3.5"/>`;
    } else {
      s += o.mood === 'grin' ? `<path d="M${x - 5},${y + 6} Q${x},${y + 12} ${x + 5},${y + 6} Z" fill="${C.plum}" stroke-width="1.2"/>`
        : `<path d="M${x - 4},${y + 7} Q${x},${y + 10} ${x + 4},${y + 7}" fill="none" stroke-width="1.3"/>`;
    }
    s += hat(x, y, o);
    return s;
  }

  function hat(x, y, o) {
    const c = o.hatCol, t = o.acc ?? o.trim;
    switch (o.hat) {
      case 'beret': return `<ellipse cx="${x + 3}" cy="${y - 12}" rx="17" ry="6.5" fill="${c}"/><circle cx="${x + 3}" cy="${y - 19}" r="2.5" fill="${c}"/>`;
      case 'feather': return `<path d="M${x + 4},${y - 14} Q${x + 22},${y - 34} ${x + 26},${y - 20} Q${x + 18},${y - 22} ${x + 6},${y - 12} Z" fill="${t}"/>` +
        `<path d="M${x - 14},${y - 6} Q${x - 14},${y - 24} ${x},${y - 24} Q${x + 14},${y - 24} ${x + 14},${y - 6} Z" fill="${c}"/><path d="M${x - 15},${y - 7} H${x + 15}" stroke-width="3.5" stroke="${INK}"/>`;
      case 'cap': return `<path d="M${x - 14},${y - 5} Q${x - 14},${y - 23} ${x},${y - 23} Q${x + 14},${y - 23} ${x + 14},${y - 5} Z" fill="${c}"/>` +
        `<path d="M${x + 4},${y - 7} Q${x + 20},${y - 9} ${x + 23},${y - 4} H${x + 4} Z" fill="${c}"/>` + dot(x, y - 23, 2.4, t);
      case 'helmet': return `<path d="M${x - 15},${y - 2} Q${x - 15},${y - 26} ${x},${y - 26} Q${x + 15},${y - 26} ${x + 15},${y - 2} Z" fill="${C.steel}"/>` +
        `<path d="M${x - 3},${y - 26} Q${x + 2},${y - 38} ${x + 16},${y - 34} Q${x + 8},${y - 30} ${x + 3},${y - 25} Z" fill="${t}"/><path d="M${x - 15},${y - 4} H${x + 15}" stroke-width="2.5" stroke="${INK}"/>`;
      case 'straw': return `<ellipse cx="${x}" cy="${y - 10}" rx="23" ry="5" fill="#ecc96e"/>` +
        `<path d="M${x - 11},${y - 10} Q${x - 11},${y - 26} ${x},${y - 26} Q${x + 11},${y - 26} ${x + 11},${y - 10} Z" fill="#ecc96e"/><path d="M${x - 11},${y - 14} H${x + 11}" stroke="${t}" stroke-width="3.5"/>`;
      case 'turban': return `<path d="M${x - 15},${y - 4} Q${x - 18},${y - 28} ${x},${y - 28} Q${x + 18},${y - 28} ${x + 15},${y - 4} Q${x},${y - 12} ${x - 15},${y - 4} Z" fill="${c}"/>` +
        `<path d="M${x - 13},${y - 12} Q${x},${y - 22} ${x + 13},${y - 12}" fill="none" stroke="${INK}" stroke-width="1.2"/><circle cx="${x}" cy="${y - 17}" r="3" fill="${t}"/>`;
      case 'floppy': return `<path d="M${x - 20},${y - 6} Q${x - 22},${y - 16} ${x - 10},${y - 18} Q${x - 6},${y - 30} ${x + 8},${y - 26} Q${x + 24},${y - 24} ${x + 22},${y - 8} Q${x},${y - 14} ${x - 20},${y - 6} Z" fill="${c}"/>` +
        `<path d="M${x + 12},${y - 25} Q${x + 18},${y - 36} ${x + 26},${y - 34}" fill="none" stroke="${t}" stroke-width="3"/>`;
      case 'crown3': return `<path d="M${x - 13},${y - 9} L${x - 15},${y - 30} L${x - 6},${y - 20} L${x},${y - 34} L${x + 6},${y - 20} L${x + 15},${y - 30} L${x + 13},${y - 9} Z" fill="${C.mustard}"/>` +
        dot(x, y - 14, 2.5, t) + dot(x - 15, y - 31, 2, C.mustard) + dot(x + 15, y - 31, 2, C.mustard);
      case 'crown5': return `<path d="M${x - 14},${y - 9} L${x - 15},${y - 28} L${x - 9},${y - 19} L${x - 5},${y - 30} L${x},${y - 20} L${x + 5},${y - 30} L${x + 9},${y - 19} L${x + 15},${y - 28} L${x + 14},${y - 9} Z" fill="${C.mustard}"/>` +
        `<path d="M${x - 14},${y - 12} H${x + 14}" stroke="${t}" stroke-width="3"/>`;
      case 'dome': return `<path d="M${x - 14},${y - 9} Q${x - 14},${y - 32} ${x},${y - 32} Q${x + 14},${y - 32} ${x + 14},${y - 9} Z" fill="${t}"/>` +
        `<path d="M${x - 15},${y - 9} V${y - 15} H${x + 15} V${y - 9} Z" fill="${C.mustard}"/><path d="M${x},${y - 32} V${y - 40} M${x - 4},${y - 36} H${x + 4}" stroke="${C.mustard}" stroke-width="2.5"/>`;
      case 'laurel': return [0, 1, 2, 3].map(i => {
        const a = (160 - i * 30) * Math.PI / 180;
        return `<ellipse cx="${(x + 15 * Math.cos(a)).toFixed(1)}" cy="${(y - 6 - 12 * Math.sin(a)).toFixed(1)}" rx="2.5" ry="5" transform="rotate(${-70 + i * 30} ${(x + 15 * Math.cos(a)).toFixed(1)} ${(y - 6 - 12 * Math.sin(a)).toFixed(1)})" fill="${C.leaf}"/>` +
          `<ellipse cx="${(x - 15 * Math.cos(a)).toFixed(1)}" cy="${(y - 6 - 12 * Math.sin(a)).toFixed(1)}" rx="2.5" ry="5" transform="rotate(${70 - i * 30} ${(x - 15 * Math.cos(a)).toFixed(1)} ${(y - 6 - 12 * Math.sin(a)).toFixed(1)})" fill="${C.leaf}"/>`;
      }).join('') + `<path d="M${x - 14},${y - 8} L${x - 15},${y - 24} L${x - 6},${y - 16} L${x},${y - 28} L${x + 6},${y - 16} L${x + 15},${y - 24} L${x + 14},${y - 8} Z" fill="${C.mustard}"/>`;
      default: return '';
    }
  }

  // The suit symbol held in a raised hand at (hx, hy): long ones by the grip, round ones above the hand
  function held(suit, hx, hy, size) {
    const long = suit === 'spade' || suit === 'bastoni';
    return long ? sym(suit, hx, hy - size * 0.36, size * 1.45, 0, 1) : sym(suit, hx, hy - size * 0.45, size, 0, 2);
  }

  // Standing figure, feet at (x, 146); o: { tunic, trim, legs, robe, cape, ... head options }
  function figure(suit, o) {
    const x = o.x ?? 46, f = 146;
    let s = `<ellipse cx="${x}" cy="${f + 1}" rx="26" ry="4" fill="${C.peach}" stroke="none"/>`;
    if (o.robe) {
      s += `<path d="M${x - 22},${f - 84} Q${x - 32},${f - 30} ${x - 30},${f} H${x + 30} Q${x + 32},${f - 30} ${x + 22},${f - 84} Z" fill="${o.cape}"/>`;
      s += `<path d="M${x - 17},${f - 84} H${x + 17} L${x + 22},${f - 2} H${x - 22} Z" fill="${o.tunic}"/>`;
      s += `<path d="M${x},${f - 60} V${f - 2}" stroke="${o.trim}" stroke-width="4"/>`;
      s += `<ellipse cx="${x - 9}" cy="${f - 1}" rx="7" ry="3.5" fill="${C.brown}"/><ellipse cx="${x + 9}" cy="${f - 1}" rx="7" ry="3.5" fill="${C.brown}"/>`;
    } else {
      s += limb(x - 7, f - 40, x - 8, f - 6, 8, o.legs) + limb(x + 7, f - 40, x + 8, f - 6, 8, o.legs);
      s += `<ellipse cx="${x - 10}" cy="${f - 2}" rx="8" ry="4" fill="${C.brown}"/><ellipse cx="${x + 10}" cy="${f - 2}" rx="8" ry="4" fill="${C.brown}"/>`;
      s += `<path d="M${x - 17},${f - 84} H${x + 17} Q${x + 22},${f - 60} ${x + 20},${f - 36} H${x - 20} Q${x - 22},${f - 60} ${x - 17},${f - 84} Z" fill="${o.tunic}"/>`;
      s += `<path d="M${x - 20},${f - 40} H${x + 20}" stroke="${o.trim}" stroke-width="4"/>`;
    }
    s += `<rect x="${x - 18}" y="${f - 64}" width="36" height="5" fill="${C.mustard}"/>`;          // belt
    s += limb(x - 16, f - 80, x - 22, f - 52, 7, o.robe ? o.cape : o.tunic) + `<circle cx="${x - 22}" cy="${f - 50}" r="4" fill="${SKIN}"/>`;
    s += limb(x + 16, f - 80, x + 28, f - 64, 7, o.robe ? o.cape : o.tunic);
    s += held(suit, x + 30, f - 62, o.robe ? 30 : 32) + `<circle cx="${x + 30}" cy="${f - 62}" r="4" fill="${SKIN}"/>`;
    s += `<ellipse cx="${x}" cy="${f - 84}" rx="14" ry="4.5" fill="${o.trim}"/>`;                // collar
    s += head(x, f - 98, o);
    return s;
  }

  // Rider on a horse facing right
  function rider(suit, o) {
    const hc = o.horse, mane = o.mane;
    let s = `<ellipse cx="50" cy="147" rx="36" ry="4" fill="${C.peach}" stroke="none"/>`;
    s += `<path d="M24,104 Q8,112 12,134 Q18,122 26,112 Z" fill="${mane}"/>`;                                  // tail
    s += limb(32, 114, 31, 142, 6, shade(hc)) + limb(66, 114, 69, 142, 6, shade(hc));                         // far legs
    s += limb(38, 114, 38, 143, 6.5, hc) + limb(60, 114, 61, 143, 6.5, hc);                                     // near legs
    s += [31, 69, 38, 61].map(lx => `<rect x="${lx - 4}" y="140" width="8" height="5" rx="1.5" fill="${C.brown}"/>`).join('');
    s += `<ellipse cx="48" cy="108" rx="27" ry="14" fill="${hc}"/>`;                                           // body
    s += `<path d="M60,104 Q63,86 69,74 L83,80 Q78,94 74,108 Z" fill="${hc}"/>`;                                // neck
    s += `<path d="M69,68 Q77,60 87,66 L95,80 Q96,88 88,88 L80,84 Q71,80 69,68 Z" fill="${hc}"/>`;              // head
    s += `<path d="M71,66 L73,57 L78,64 Z" fill="${hc}"/>` + dot(81, 72, 1.7, INK) + dot(92, 84, 1.2, INK);
    s += `<path d="M69,64 Q60,82 59,102 Q66,86 72,72 Z" fill="${mane}"/>`;                                    // mane
    s += `<path d="M34,95 H60 V114 Q47,119 34,114 Z" fill="${o.cloth}"/><path d="M34,111 Q47,116 60,111" fill="none" stroke="${C.mustard}" stroke-width="2.5"/>`;
    // the rider
    s += `<path d="M38,96 H58 L55,70 H41 Z" fill="${o.tunic}"/>`;
    s += limb(50, 98, 53, 118, 7, o.legs) + `<ellipse cx="55" cy="121" rx="7" ry="3.5" fill="${C.brown}"/>`;
    s += `<rect x="40" y="84" width="17" height="4" fill="${C.mustard}"/>`;
    s += limb(43, 74, 38, 90, 6, o.tunic) + `<circle cx="38" cy="91" r="3.6" fill="${SKIN}"/>`;
    s += limb(54, 74, 66, 64, 6, o.tunic) + held(suit, 68, 62, 26) + `<circle cx="68" cy="62" r="3.6" fill="${SKIN}"/>`;
    s += `<ellipse cx="48" cy="70" rx="11" ry="3.5" fill="${o.trim}"/>`;
    s += head(48, 56, o);
    return s;
  }
  function shade(hex) {          // a darker version of a colour, for the far legs
    const n = parseInt(hex.slice(1), 16), k = 0.78;
    return '#' + [16, 8, 0].map(b => Math.round(((n >> b) & 255) * k).toString(16).padStart(2, '0')).join('');
  }

  const FACES = {
    denari: {
      8: s => figure(s, { tunic: C.mustard, trim: C.tomato, legs: C.plum, hat: 'beret', hatCol: C.plum, hair: C.dark, mood: 'grin' }),
      9: s => rider(s, { horse: C.wood, mane: C.dark, cloth: C.tomato, tunic: C.mustard, trim: C.terra, legs: C.plum, hat: 'feather', hatCol: C.tomato, acc: C.leaf, hair: C.dark }),
      10: s => figure(s, { robe: true, tunic: C.mustard, cape: C.tomato, trim: C.cream, hat: 'crown3', acc: C.teal, beard: C.dark, hair: C.dark }),
    },
    coppe: {
      8: s => figure(s, { tunic: C.tomato, trim: C.mustard, legs: C.olive, hat: 'feather', hatCol: C.olive, hair: C.brown }),
      9: s => rider(s, { horse: '#eedfc0', mane: C.gold, cloth: C.teal, tunic: C.tomato, trim: C.mustard, legs: C.olive, hat: 'turban', hatCol: C.cream, hair: null }),
      10: s => figure(s, { robe: true, tunic: C.tomato, cape: C.plum, trim: C.mustard, hat: 'crown5', beard: C.terra, hair: C.terra, mood: 'sleepy' }),
    },
    spade: {
      8: s => figure(s, { tunic: C.teal, trim: C.mustard, legs: C.plum, hat: 'cap', hatCol: C.tomato, acc: C.mustard, hair: C.brown, mood: 'grin' }),
      9: s => rider(s, { horse: '#6b4430', mane: INK, cloth: C.mustard, tunic: C.teal, trim: C.tomato, legs: C.brown, hat: 'helmet', hatCol: C.steel, acc: C.tomato, hair: null }),
      10: s => figure(s, { robe: true, tunic: C.teal, cape: C.terra, trim: C.mustard, hat: 'dome', beard: C.grey, hair: C.grey }),
    },
    bastoni: {
      8: s => figure(s, { tunic: C.olive, trim: C.terra, legs: C.wood, hat: 'straw', hatCol: '#ecc96e', hair: C.dark, mood: 'grin' }),
      9: s => rider(s, { horse: C.grey, mane: C.cream, cloth: C.terra, tunic: C.olive, trim: C.mustard, legs: C.tomato, hat: 'floppy', hatCol: C.terra, acc: C.leaf, hair: C.dark }),
      10: s => figure(s, { robe: true, tunic: C.olive, cape: C.mustard, trim: C.terra, hat: 'laurel', beard: C.brown, hair: C.brown }),
    },
  };

  function corner(v, col) {
    const t = `font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="15" fill="${col}" stroke="none" text-anchor="middle"`;
    return `<text x="11.5" y="20" ${t}>${v}</text><text x="11.5" y="20" ${t} transform="rotate(180 50 82.5)">${v}</text>`;
  }

  function face(suit, v) {
    const body = v >= 8 ? FACES[suit][v](suit) : numberCard(suit, v);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 165">` +
      `<rect width="100" height="165" fill="${CREAM}"/>` +
      `<rect x="4.5" y="4.5" width="91" height="156" rx="6" fill="none" stroke="${FRAME}" stroke-width="1.4"/>` +
      corner(v, ACCENT[suit]) +
      `<g stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;
  }

  function back() {
    const bg = '#c8582f', tile = '#d76b3e';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 165">` +
      `<defs><pattern id="bk" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
      `<rect width="10" height="10" fill="${bg}"/><rect width="5" height="5" fill="${tile}"/><circle cx="7.5" cy="7.5" r="1" fill="${C.light}"/></pattern></defs>` +
      `<rect width="100" height="165" fill="${bg}"/>` +
      `<rect x="6" y="6" width="88" height="153" rx="5" fill="url(#bk)" stroke="${CREAM}" stroke-width="2.2"/>` +
      `<g stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round" stroke-linecap="round">` +
      `<circle cx="50" cy="82.5" r="25" fill="${CREAM}"/>` + sunburst(50, 82.5, 22, C.mustard) + sym('denari', 50, 82.5, 26, 0, 0) +
      `</g></svg>`;
  }

  const cache = new Map();
  const toUrl = svg => 'data:image/svg+xml,' + encodeURIComponent(svg);
  window.CardArt = {
    face, back,
    url(suit, value) {
      const k = `${suit}-${value}`;
      if (!cache.has(k)) cache.set(k, toUrl(face(suit, value)));
      return cache.get(k);
    },
    backUrl() {
      if (!cache.has('back')) cache.set('back', toUrl(back()));
      return cache.get('back');
    },
  };
})();
