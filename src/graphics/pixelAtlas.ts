import * as THREE from 'three';

export interface PixelSprite {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
}

export interface PixelAtlas {
  tiles: Record<string, HTMLCanvasElement>;
  sprites: Record<string, PixelSprite>;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function toNearestTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
}

function addDarkOutline(canvas: HTMLCanvasElement, outlineColor = '#121016'): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;
  const src = ctx.getImageData(0, 0, w, h);
  const data = src.data;
  const out = new Uint8ClampedArray(data);

  const hex = outlineColor.replace('#', '');
  const oR = parseInt(hex.slice(0, 2), 16);
  const oG = parseInt(hex.slice(2, 4), 16);
  const oB = parseInt(hex.slice(4, 6), 16);

  const isOpaque = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return data[(y * w + x) * 4 + 3] > 40;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 40) continue;
      if (isOpaque(x - 1, y) || isOpaque(x + 1, y) || isOpaque(x, y - 1) || isOpaque(x, y + 1)) {
        out[idx] = oR;
        out[idx + 1] = oG;
        out[idx + 2] = oB;
        out[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(new ImageData(out, w, h), 0, 0);
}

// =========================================================================
// 16x16 TERRAIN & FLOOR TILES
// =========================================================================

function buildTerrainTile(kind: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(16, 16);
  const fillNoise = (base: string, d1: string, d2: string, seedOffset: number) => {
    px(ctx, 0, 0, 16, 16, base);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const h = ((x * 37 + y * 91 + seedOffset * 17) ^ (x * 13)) & 31;
        if (h < 5) px(ctx, x, y, 1, 1, d1);
        else if (h === 12 || h === 23) px(ctx, x, y, 1, 1, d2);
      }
    }
  };

  if (kind === 'grass') {
    fillNoise('#486e3b', '#3d5e31', '#5c8647', 1);
    px(ctx, 3, 5, 1, 2, '#6c9c53');
    px(ctx, 11, 11, 1, 2, '#6c9c53');
  } else if (kind === 'grass_lush') {
    fillNoise('#3e6435', '#32542b', '#548244', 2);
    px(ctx, 4, 4, 1, 2, '#73a658');
    px(ctx, 12, 7, 1, 2, '#73a658');
    px(ctx, 7, 12, 1, 1, '#d9b95b'); // tiny wildflower
  } else if (kind === 'grass_autumn') {
    fillNoise('#7d6133', '#664d26', '#9b773c', 3);
    px(ctx, 5, 6, 1, 2, '#b86832');
    px(ctx, 11, 10, 1, 2, '#c89242');
  } else if (kind === 'grass_winter') {
    fillNoise('#b8c6d1', '#9fb0bd', '#d4e0e8', 4);
    px(ctx, 4, 7, 2, 1, '#e8f1f7');
    px(ctx, 10, 12, 2, 1, '#8c9eaa');
  } else if (kind === 'dirt') {
    fillNoise('#6e553c', '#5b4530', '#83674a', 5);
    px(ctx, 3, 10, 2, 1, '#4c3825');
  } else if (kind === 'fertile') {
    fillNoise('#523d2c', '#422f21', '#654c38', 6);
    for (let y = 2; y < 16; y += 4) px(ctx, 0, y, 16, 1, '#3b291c');
  } else if (kind === 'stone') {
    fillNoise('#676d75', '#555b63', '#7d838c', 7);
    px(ctx, 2, 3, 5, 1, '#484d54');
    px(ctx, 9, 10, 5, 1, '#484d54');
  } else if (kind === 'ruin_stone') {
    fillNoise('#565b66', '#464b55', '#6b7280', 8);
    px(ctx, 0, 0, 16, 1, '#2f333b');
    px(ctx, 0, 8, 16, 1, '#2f333b');
    px(ctx, 8, 0, 1, 8, '#2f333b');
    px(ctx, 3, 8, 1, 8, '#2f333b');
    px(ctx, 10, 3, 2, 2, '#4ba8b5'); // faint etched rune moss
  } else if (kind === 'water_shallow') {
    fillNoise('#2f738f', '#27637c', '#4595b5', 9);
    px(ctx, 2, 4, 4, 1, '#86d6ec');
    px(ctx, 9, 11, 5, 1, '#7bc8df');
  } else if (kind === 'water_deep') {
    fillNoise('#1c4966', '#153a52', '#286082', 10);
    px(ctx, 3, 6, 4, 1, '#4fa3c7');
    px(ctx, 10, 12, 3, 1, '#4fa3c7');
  } else if (kind === 'wood_floor') {
    px(ctx, 0, 0, 16, 16, '#845936');
    for (let y = 0; y < 16; y += 4) {
      px(ctx, 0, y, 16, 1, '#583921');
      px(ctx, 0, y + 1, 16, 1, '#966740');
    }
    px(ctx, 7, 0, 1, 4, '#583921');
    px(ctx, 12, 4, 1, 4, '#583921');
    px(ctx, 4, 8, 1, 4, '#583921');
    px(ctx, 10, 12, 1, 4, '#583921');
  } else if (kind === 'stone_floor') {
    px(ctx, 0, 0, 16, 16, '#7a7f87');
    px(ctx, 0, 0, 16, 1, '#4d5259');
    px(ctx, 0, 8, 16, 1, '#4d5259');
    px(ctx, 0, 0, 1, 16, '#4d5259');
    px(ctx, 8, 0, 1, 8, '#4d5259');
    px(ctx, 4, 8, 1, 8, '#4d5259');
    px(ctx, 1, 1, 6, 1, '#9399a3');
    px(ctx, 9, 1, 6, 1, '#9399a3');
    px(ctx, 5, 9, 10, 1, '#9399a3');
  }

  return c;
}

// =========================================================================
// HI-BIT CHARACTER SPRITES (24x24 WITH DARK PIXEL OUTLINES)
// =========================================================================

function buildColonistSprite(role: string, stepFrame: 0 | 1): PixelSprite {
  const [c, ctx] = makeCanvas(24, 24);
  const legOff = stepFrame === 1 ? 1 : 0;

  // Boots
  px(ctx, 8, 19 - legOff, 3, 3, '#332419');
  px(ctx, 13, 19 + legOff - 1, 3, 3, '#332419');

  if (role === 'Artificer') {
    // Leather apron + cream tunic
    px(ctx, 7, 11, 10, 8, '#d9cbb3');
    px(ctx, 8, 12, 8, 7, '#875029'); // leather apron
    px(ctx, 9, 13, 6, 2, '#c79546'); // brass buckle belt
    // Head & Aviator Cap with Brass Goggles
    px(ctx, 8, 5, 8, 6, '#e8be96');
    px(ctx, 7, 4, 10, 3, '#5c3920');
    px(ctx, 8, 5, 3, 2, '#e6b85c'); // goggle left
    px(ctx, 13, 5, 3, 2, '#e6b85c'); // goggle right
    px(ctx, 9, 5, 1, 1, '#68e3f2'); // cyan lens glint
    px(ctx, 14, 5, 1, 1, '#68e3f2');
    // Wrench in right hand
    px(ctx, 17, 10, 2, 7, '#a5adb8');
    px(ctx, 16, 9, 4, 2, '#d1d8e0');
  } else if (role === 'Knight') {
    // Cobalt & gold royal tabard over steel armor
    px(ctx, 7, 11, 10, 8, '#30548c');
    px(ctx, 11, 11, 2, 8, '#e0b354'); // gold trim
    px(ctx, 6, 12, 2, 5, '#9ea8b5'); // pauldrons
    px(ctx, 16, 12, 2, 5, '#9ea8b5');
    // Visored steel helm + crimson plume
    px(ctx, 8, 4, 8, 7, '#aeb8c4');
    px(ctx, 9, 7, 6, 2, '#222833'); // visor slit
    px(ctx, 10, 2, 4, 2, '#c43b3b'); // plume
    // Kite shield & sword
    px(ctx, 4, 12, 4, 6, '#3962a3');
    px(ctx, 5, 13, 2, 4, '#e5b869');
    px(ctx, 18, 7, 2, 9, '#dce3ec');
    px(ctx, 17, 14, 4, 1, '#d8a856');
  } else if (role === 'Alchemist') {
    // Deep plum hooded cloak + arcane lantern
    px(ctx, 6, 10, 12, 9, '#503266');
    px(ctx, 8, 12, 8, 7, '#6d448a');
    px(ctx, 10, 12, 4, 7, '#d8a856'); // rune stole
    // Hooded head
    px(ctx, 7, 4, 10, 7, '#462a59');
    px(ctx, 9, 6, 6, 4, '#e5b994');
    px(ctx, 10, 7, 1, 1, '#58e1f0');
    px(ctx, 13, 7, 1, 1, '#58e1f0');
    // Glowing cyan lantern staff
    px(ctx, 18, 7, 1, 12, '#7d5432');
    px(ctx, 17, 5, 3, 4, '#58e1f0');
    px(ctx, 18, 6, 1, 2, '#d9fdff');
  } else if (role === 'Pioneer') {
    // Forest cloak + fur collar + explorer pack
    px(ctx, 6, 11, 12, 8, '#3f6b47');
    px(ctx, 7, 10, 10, 2, '#c9b89e'); // fur trim
    px(ctx, 9, 13, 6, 2, '#694426'); // leather strap
    px(ctx, 5, 11, 2, 6, '#7a5230'); // pack edge
    // Head + ranger cap
    px(ctx, 8, 5, 8, 5, '#e8be96');
    px(ctx, 7, 3, 10, 3, '#5c4128');
    px(ctx, 10, 7, 1, 1, '#1e1b18');
    px(ctx, 13, 7, 1, 1, '#1e1b18');
    // Bow
    px(ctx, 18, 8, 1, 9, '#9c6838');
    px(ctx, 19, 9, 1, 7, '#d4c8b0');
  } else {
    // Clockwork Aether Golem!
    px(ctx, 6, 18 - legOff, 4, 4, '#70522a');
    px(ctx, 14, 18 + legOff - 1, 4, 4, '#70522a');
    px(ctx, 5, 9, 14, 10, '#b5843c'); // heavy brass torso
    px(ctx, 7, 10, 10, 8, '#d4a352');
    px(ctx, 9, 12, 6, 4, '#38c7db'); // glowing cyan aether core!
    px(ctx, 10, 13, 4, 2, '#c4fbff');
    // Riveted head dome + cyan optic
    px(ctx, 8, 4, 8, 5, '#9e7030');
    px(ctx, 9, 6, 6, 2, '#58e1f0');
    // Heavy piston arms
    px(ctx, 3, 10, 3, 7, '#757d8a');
    px(ctx, 18, 10, 3, 7, '#757d8a');
  }

  addDarkOutline(c);
  return { canvas: c, texture: toNearestTexture(c) };
}

function buildEnemySprite(kind: string, stepFrame: 0 | 1): PixelSprite {
  const [c, ctx] = makeCanvas(24, 24);
  const legOff = stepFrame === 1 ? 1 : 0;

  if (kind === 'sky_corsair') {
    px(ctx, 8, 19 - legOff, 3, 3, '#261e1c');
    px(ctx, 13, 19 + legOff - 1, 3, 3, '#261e1c');
    px(ctx, 7, 11, 10, 8, '#7a2525'); // crimson corsair coat
    px(ctx, 9, 12, 6, 6, '#382a29');
    px(ctx, 8, 5, 8, 6, '#ddb592');
    px(ctx, 6, 3, 12, 3, '#2b2429'); // tricorn hat
    px(ctx, 9, 4, 6, 1, '#d8a856');
    px(ctx, 16, 12, 6, 2, '#59422c'); // brass musket
    px(ctx, 19, 11, 3, 2, '#d8a856');
  } else if (kind === 'iron_merc') {
    px(ctx, 8, 19 - legOff, 3, 3, '#2a2e36');
    px(ctx, 13, 19 + legOff - 1, 3, 3, '#2a2e36');
    px(ctx, 6, 10, 12, 9, '#4c525e'); // dark iron armor
    px(ctx, 8, 11, 8, 6, '#697080');
    px(ctx, 8, 4, 8, 6, '#5c6370');
    px(ctx, 9, 6, 6, 2, '#e65c40'); // menacing visor
    px(ctx, 3, 11, 4, 7, '#343942'); // heavy shield
    px(ctx, 18, 6, 2, 12, '#8b93a1'); // halberd
  } else if (kind === 'pale_cultist') {
    px(ctx, 7, 10, 10, 11, '#d9d6cc'); // pale bone robes
    px(ctx, 9, 11, 6, 9, '#3e2d63'); // indigo rune sash
    px(ctx, 8, 4, 8, 6, '#e6e2d8'); // hood
    px(ctx, 10, 6, 4, 3, '#201830');
    px(ctx, 10, 7, 1, 1, '#a970ff');
    px(ctx, 13, 7, 1, 1, '#a970ff');
    px(ctx, 17, 7, 4, 4, '#9a63ff'); // arcane orb
    px(ctx, 18, 8, 2, 2, '#e8d9ff');
  } else if (kind === 'arcane_wolf') {
    // Four-legged dark wolf with glowing cyan arcane mane
    px(ctx, 5, 13, 13, 5, '#2b3040');
    px(ctx, 6, 18 - legOff, 2, 4, '#1f2330');
    px(ctx, 15, 18 + legOff - 1, 2, 4, '#1f2330');
    px(ctx, 15, 10, 5, 5, '#353c52'); // head
    px(ctx, 17, 11, 2, 1, '#58e1f0'); // glowing eye
    px(ctx, 10, 11, 6, 3, '#48c8db'); // arcane spine crystals
    px(ctx, 3, 12, 3, 2, '#48c8db'); // tail tip
  } else {
    // Ruin Stone Guardian
    px(ctx, 6, 18 - legOff, 4, 4, '#505661');
    px(ctx, 14, 18 + legOff - 1, 4, 4, '#505661');
    px(ctx, 4, 7, 16, 12, '#6c7380');
    px(ctx, 6, 9, 12, 8, '#555b66');
    px(ctx, 10, 10, 4, 6, '#58e1f0'); // glowing ruin rune chest
    px(ctx, 8, 3, 8, 5, '#7c8491');
    px(ctx, 10, 5, 4, 2, '#9cf7ff');
  }

  addDarkOutline(c);
  return { canvas: c, texture: toNearestTexture(c) };
}

// =========================================================================
// NATURE & STRUCTURE SPRITES (24x24 / 32x32)
// =========================================================================

function buildPropOrStructSprite(key: string): PixelSprite {
  const size =
    key === 'royal_boiler' ||
    key === 'skyship_drydock' ||
    key === 'citadel_beacon' ||
    key === 'tree_pine' ||
    key === 'tree_oak' ||
    key === 'ruin_monolith'
      ? 32
      : 24;
  const [c, ctx] = makeCanvas(size, size);

  if (key === 'tree_pine' || key === 'tree_pine_autumn' || key === 'tree_pine_winter') {
    const leafDark = key === 'tree_pine_autumn' ? '#7a441f' : key === 'tree_pine_winter' ? '#36544e' : '#1f4a2e';
    const leafMid = key === 'tree_pine_autumn' ? '#a65e29' : key === 'tree_pine_winter' ? '#4d7369' : '#2e693e';
    const leafTop = key === 'tree_pine_autumn' ? '#d4863b' : key === 'tree_pine_winter' ? '#dceaf2' : '#4a8c54';
    px(ctx, 14, 24, 4, 7, '#5c3a21');
    px(ctx, 6, 19, 20, 6, leafDark);
    px(ctx, 8, 14, 16, 6, leafMid);
    px(ctx, 10, 9, 12, 6, leafMid);
    px(ctx, 12, 4, 8, 6, leafTop);
    px(ctx, 14, 2, 4, 3, leafTop);
    if (key === 'tree_pine_winter') {
      px(ctx, 9, 14, 14, 2, '#e6f2fa');
      px(ctx, 7, 19, 18, 2, '#d8e8f2');
    }
  } else if (key === 'tree_oak' || key === 'tree_oak_autumn' || key === 'tree_oak_winter') {
    const c1 = key === 'tree_oak_autumn' ? '#8c4220' : key === 'tree_oak_winter' ? '#586970' : '#2c5e31';
    const c2 = key === 'tree_oak_autumn' ? '#c97128' : key === 'tree_oak_winter' ? '#92a5ad' : '#458240';
    const c3 = key === 'tree_oak_autumn' ? '#e8a841' : key === 'tree_oak_winter' ? '#e3eff5' : '#69ab52';
    px(ctx, 13, 19, 6, 12, '#634025');
    px(ctx, 6, 8, 20, 13, c1);
    px(ctx, 8, 5, 16, 12, c2);
    px(ctx, 10, 4, 12, 7, c3);
  } else if (key === 'vein_coal') {
    px(ctx, 4, 9, 16, 12, '#4d525c');
    px(ctx, 6, 6, 12, 10, '#626873');
    px(ctx, 7, 10, 4, 4, '#1b1d24');
    px(ctx, 13, 8, 4, 5, '#1b1d24');
    px(ctx, 14, 9, 1, 1, '#585f70');
  } else if (key === 'vein_iron') {
    px(ctx, 4, 9, 16, 12, '#5a606b');
    px(ctx, 6, 6, 12, 10, '#747b87');
    px(ctx, 7, 10, 4, 4, '#b8764f');
    px(ctx, 13, 9, 4, 4, '#c78c61');
    px(ctx, 14, 10, 2, 1, '#e6d3be');
  } else if (key === 'vein_aether') {
    px(ctx, 5, 13, 14, 8, '#3f4552');
    // Glowing cyan/violet crystal spires
    px(ctx, 7, 5, 4, 11, '#269eb3');
    px(ctx, 8, 6, 2, 8, '#7af0ff');
    px(ctx, 12, 3, 5, 13, '#38c7db');
    px(ctx, 13, 4, 2, 10, '#ccfdff');
    px(ctx, 16, 8, 3, 8, '#8966f0');
  } else if (key === 'ruin_pillar') {
    px(ctx, 7, 4, 10, 18, '#7a808c');
    px(ctx, 6, 4, 12, 3, '#979eab');
    px(ctx, 6, 19, 12, 3, '#5c616b');
    px(ctx, 10, 9, 2, 7, '#4c525c');
    px(ctx, 12, 11, 2, 2, '#53b888');
  } else if (key === 'ruin_monolith') {
    px(ctx, 10, 4, 12, 26, '#505663');
    px(ctx, 12, 2, 8, 4, '#6a7282');
    px(ctx, 14, 8, 4, 14, '#36b9cc');
    px(ctx, 15, 9, 2, 12, '#bffbff');
    px(ctx, 8, 27, 16, 4, '#3b404a');
  } else if (key === 'berry_bush') {
    px(ctx, 5, 9, 14, 11, '#2d5c33');
    px(ctx, 7, 7, 10, 9, '#458046');
    px(ctx, 8, 10, 2, 2, '#d94854');
    px(ctx, 13, 12, 2, 2, '#d94854');
    px(ctx, 11, 8, 2, 2, '#e65c67');
  } else if (key === 'crop_wheat') {
    for (let x = 5; x <= 17; x += 3) {
      px(ctx, x, 10, 2, 10, '#a68232');
      px(ctx, x, 7, 2, 5, '#e8c456');
    }
  } else if (key === 'crop_herbs') {
    px(ctx, 6, 11, 12, 9, '#2e7054');
    px(ctx, 8, 8, 8, 7, '#4aa37b');
    px(ctx, 9, 9, 2, 2, '#76edf5');
    px(ctx, 13, 10, 2, 2, '#76edf5');
  } else if (key === 'supply_crate') {
    px(ctx, 4, 7, 16, 14, '#8a5d34');
    px(ctx, 5, 8, 14, 12, '#a37143');
    px(ctx, 4, 12, 16, 2, '#c79546'); // brass band
    px(ctx, 11, 7, 2, 14, '#5e3c1f');
  } else if (key === 'royal_boiler') {
    // Iconic Royal Aether-Steam Boiler (32x32)
    px(ctx, 5, 22, 22, 8, '#4e545e'); // stone hearth base
    px(ctx, 7, 10, 18, 15, '#b88337'); // riveted brass drum
    px(ctx, 9, 8, 14, 15, '#d9a44e');
    px(ctx, 10, 5, 12, 5, '#b88337'); // brass dome
    px(ctx, 11, 2, 3, 6, '#595f6b'); // twin smokestacks
    px(ctx, 18, 2, 3, 6, '#595f6b');
    px(ctx, 12, 11, 8, 6, '#39c8db'); // cyan aether core glass
    px(ctx, 14, 12, 4, 4, '#c7fcff');
    px(ctx, 11, 20, 10, 5, '#e66e29'); // warm coal furnace grate
    px(ctx, 13, 21, 6, 3, '#ffd269');
  } else if (key === 'brass_boiler') {
    px(ctx, 5, 9, 14, 12, '#b37e32');
    px(ctx, 7, 7, 10, 12, '#d49d46');
    px(ctx, 10, 3, 4, 5, '#59606e');
    px(ctx, 8, 15, 8, 4, '#eb752d');
    px(ctx, 10, 16, 4, 2, '#ffd670');
  } else if (key === 'aether_condenser') {
    px(ctx, 6, 15, 12, 6, '#525866');
    px(ctx, 8, 5, 8, 12, '#2d9eb0');
    px(ctx, 10, 6, 4, 10, '#aaf8ff');
    px(ctx, 6, 8, 12, 2, '#d4a14c'); // brass coil rings
    px(ctx, 6, 12, 12, 2, '#d4a14c');
  } else if (key === 'bed') {
    px(ctx, 4, 6, 16, 15, '#734b2a');
    px(ctx, 5, 8, 14, 11, '#b84239'); // crimson wool blanket
    px(ctx, 6, 8, 12, 4, '#ebe3d5'); // pillow
  } else if (key === 'dining_table') {
    px(ctx, 3, 8, 18, 9, '#946238');
    px(ctx, 4, 9, 16, 6, '#b07848');
    px(ctx, 5, 17, 2, 4, '#5c3b1f');
    px(ctx, 17, 17, 2, 4, '#5c3b1f');
  } else if (key === 'campfire') {
    px(ctx, 5, 14, 14, 6, '#636873');
    px(ctx, 7, 13, 10, 5, '#784826');
    px(ctx, 9, 7, 6, 8, '#eb6b26');
    px(ctx, 10, 9, 4, 5, '#ffda66');
  } else if (key === 'hearth_kitchen') {
    px(ctx, 4, 6, 16, 15, '#686e78');
    px(ctx, 6, 13, 12, 6, '#d96324');
    px(ctx, 8, 14, 8, 4, '#ffd063');
    px(ctx, 7, 4, 10, 4, '#9c6c3b'); // simmering brass kettle
  } else if (key === 'steam_radiator') {
    px(ctx, 5, 7, 14, 13, '#b87639');
    for (let x = 7; x <= 15; x += 3) px(ctx, x, 8, 2, 11, '#e0a955');
    px(ctx, 6, 10, 12, 2, '#f29544');
  } else if (key === 'arc_lantern') {
    px(ctx, 10, 11, 4, 10, '#614a28');
    px(ctx, 8, 19, 8, 2, '#b8883e');
    px(ctx, 8, 5, 8, 7, '#4dd8eb');
    px(ctx, 10, 6, 4, 5, '#d6feff');
  } else if (key === 'steam_forge') {
    px(ctx, 3, 9, 18, 12, '#5a606b');
    px(ctx, 5, 11, 7, 8, '#e36324');
    px(ctx, 6, 12, 5, 5, '#ffd466');
    px(ctx, 13, 13, 7, 6, '#363b45'); // steel anvil
    px(ctx, 14, 11, 5, 2, '#9aa2b0');
    px(ctx, 12, 4, 4, 7, '#c28f3e'); // brass steam bellows
  } else if (key === 'alchemy_lab') {
    px(ctx, 4, 11, 16, 10, '#78502e');
    px(ctx, 6, 6, 4, 6, '#48d2e6'); // cyan flask
    px(ctx, 11, 5, 4, 7, '#9961f2'); // violet retort
    px(ctx, 16, 7, 3, 5, '#64d97c'); // herb vial
  } else if (key === 'research_desk') {
    px(ctx, 4, 10, 16, 11, '#7a5130');
    px(ctx, 6, 11, 8, 6, '#ede2c8'); // blueprint parchment
    px(ctx, 15, 6, 4, 6, '#d9a44c'); // brass astrolabe
  } else if (key === 'steam_turret') {
    px(ctx, 5, 13, 14, 8, '#5a606b');
    px(ctx, 7, 8, 10, 8, '#c79340');
    px(ctx, 12, 9, 9, 3, '#8c95a3'); // twin barrel
    px(ctx, 9, 10, 3, 3, '#58e1f0'); // aether targeting lens
  } else if (key === 'spike_trap') {
    px(ctx, 4, 12, 16, 8, '#6e4928');
    px(ctx, 6, 7, 2, 7, '#c2cad6');
    px(ctx, 11, 6, 2, 8, '#c2cad6');
    px(ctx, 16, 7, 2, 7, '#c2cad6');
  } else if (key === 'aether_trap') {
    px(ctx, 5, 11, 14, 9, '#3d4554');
    px(ctx, 8, 13, 8, 5, '#4ed9ed');
    px(ctx, 10, 14, 4, 3, '#d9feff');
  } else if (key === 'barricade') {
    px(ctx, 2, 10, 20, 10, '#7a512d');
    px(ctx, 3, 12, 18, 6, '#96653b');
    px(ctx, 4, 9, 4, 4, '#7e8694');
    px(ctx, 16, 9, 4, 4, '#7e8694');
  } else if (key === 'skyship_drydock') {
    // Grand Aether-Skyship Drydock (32x32)
    px(ctx, 4, 22, 24, 8, '#6b4728');
    px(ctx, 5, 12, 22, 11, '#b8853a'); // brass hull
    px(ctx, 7, 14, 18, 7, '#d9a652');
    px(ctx, 8, 4, 16, 9, '#d6cbb8'); // canvas airship balloon
    px(ctx, 10, 5, 12, 6, '#efe6d5');
    px(ctx, 12, 15, 8, 4, '#58e1f0'); // aether turbine core
  } else if (key === 'citadel_beacon') {
    // Ancient Aether Citadel Beacon (32x32)
    px(ctx, 6, 24, 20, 6, '#5c6370');
    px(ctx, 9, 14, 14, 11, '#7a8291');
    px(ctx, 11, 4, 10, 14, '#36c5db');
    px(ctx, 13, 2, 6, 16, '#c7fcff');
    px(ctx, 7, 11, 18, 2, '#e0ac53'); // brass orbiting ring
    px(ctx, 9, 18, 14, 2, '#e0ac53');
  } else if (key === 'airship') {
    const [ac, actx] = makeCanvas(48, 28);
    // Airship envelope
    px(actx, 6, 4, 36, 13, '#cfc1a6');
    px(actx, 10, 2, 28, 13, '#e8dcc5');
    px(actx, 12, 4, 24, 2, '#b8853a'); // brass ribs
    px(actx, 12, 11, 24, 2, '#b8853a');
    // Gondola & glowing thruster
    px(actx, 15, 18, 18, 7, '#754b28');
    px(actx, 17, 19, 14, 4, '#c79342');
    px(actx, 6, 10, 4, 5, '#58e1f0'); // aft aether propeller glow
    addDarkOutline(ac);
    return { canvas: ac, texture: toNearestTexture(ac) };
  }

  addDarkOutline(c);
  return { canvas: c, texture: toNearestTexture(c) };
}

function buildWallTexture(kind: 'wall_timber' | 'wall_stone' | 'gate_door'): PixelSprite {
  const [c, ctx] = makeCanvas(16, 16);
  if (kind === 'wall_timber') {
    px(ctx, 0, 0, 16, 16, '#704726');
    for (let x = 0; x < 16; x += 4) {
      px(ctx, x, 0, 1, 16, '#472b15');
      px(ctx, x + 1, 0, 2, 16, '#875832');
    }
    px(ctx, 0, 4, 16, 2, '#59371c');
    px(ctx, 0, 12, 16, 2, '#59371c');
  } else if (kind === 'wall_stone') {
    px(ctx, 0, 0, 16, 16, '#6d7480');
    for (let y = 0; y < 16; y += 4) {
      px(ctx, 0, y, 16, 1, '#3f444d');
      const off = (y / 4) % 2 === 0 ? 0 : 4;
      px(ctx, off, y, 1, 4, '#3f444d');
      px(ctx, (off + 8) % 16, y, 1, 4, '#3f444d');
      px(ctx, 1, y + 1, 14, 1, '#858d99');
    }
  } else {
    px(ctx, 0, 0, 16, 16, '#6e4524');
    px(ctx, 2, 2, 12, 12, '#8c5a32');
    px(ctx, 0, 5, 16, 2, '#c79546');
    px(ctx, 0, 11, 16, 2, '#c79546');
    px(ctx, 11, 8, 2, 2, '#e8c16b');
  }
  return { canvas: c, texture: toNearestTexture(c) };
}

function buildContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(32, 32);
  const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  g.addColorStop(0, 'rgba(8, 10, 16, 0.58)');
  g.addColorStop(0.65, 'rgba(8, 10, 16, 0.28)');
  g.addColorStop(1, 'rgba(8, 10, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPixelAtlas(): PixelAtlas {
  const tileKeys = [
    'grass',
    'grass_lush',
    'grass_autumn',
    'grass_winter',
    'dirt',
    'fertile',
    'stone',
    'ruin_stone',
    'water_shallow',
    'water_deep',
    'wood_floor',
    'stone_floor',
  ];
  const tiles: Record<string, HTMLCanvasElement> = {};
  for (const k of tileKeys) tiles[k] = buildTerrainTile(k);

  const sprites: Record<string, PixelSprite> = {};

  // Colonists (2 walk frames each)
  for (const role of ['Artificer', 'Knight', 'Alchemist', 'Pioneer', 'Golem']) {
    sprites[`col_${role}_0`] = buildColonistSprite(role, 0);
    sprites[`col_${role}_1`] = buildColonistSprite(role, 1);
  }

  // Enemies (2 walk frames each)
  for (const kind of ['sky_corsair', 'iron_merc', 'pale_cultist', 'arcane_wolf', 'ruin_guardian']) {
    sprites[`en_${kind}_0`] = buildEnemySprite(kind, 0);
    sprites[`en_${kind}_1`] = buildEnemySprite(kind, 1);
  }

  // Props & Structures
  const propKeys = [
    'tree_pine',
    'tree_pine_autumn',
    'tree_pine_winter',
    'tree_oak',
    'tree_oak_autumn',
    'tree_oak_winter',
    'vein_coal',
    'vein_iron',
    'vein_aether',
    'ruin_pillar',
    'ruin_monolith',
    'berry_bush',
    'crop_wheat',
    'crop_herbs',
    'supply_crate',
    'royal_boiler',
    'brass_boiler',
    'aether_condenser',
    'bed',
    'dining_table',
    'campfire',
    'hearth_kitchen',
    'steam_radiator',
    'arc_lantern',
    'steam_forge',
    'alchemy_lab',
    'research_desk',
    'steam_turret',
    'spike_trap',
    'aether_trap',
    'barricade',
    'skyship_drydock',
    'citadel_beacon',
    'airship',
  ];
  for (const k of propKeys) sprites[k] = buildPropOrStructSprite(k);

  // Wall textures
  sprites['wall_timber'] = buildWallTexture('wall_timber');
  sprites['wall_stone'] = buildWallTexture('wall_stone');
  sprites['gate_door'] = buildWallTexture('gate_door');

  const contactShadow = buildContactShadowTexture();

  return {
    tiles,
    sprites,
    contactShadow,
    dispose: () => {
      Object.values(sprites).forEach((s) => s.texture.dispose());
      contactShadow.dispose();
    },
  };
}
