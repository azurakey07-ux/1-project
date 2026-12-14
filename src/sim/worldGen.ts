import {
  ALL_TRAITS,
  COLONIST_NAMES,
  MAP_HEIGHT,
  MAP_WIDTH,
  STRUCTURE_DEFS,
} from './catalog';
import { recomputePowerNetworks, recomputeRoomsAndTemperature } from './networks';
import { inBounds, tileIndex } from './pathfinding';
import { SeededRng, valueNoise2D } from './rng';
import type {
  Colonist,
  ColonistRole,
  NewGameConfig,
  RuinSite,
  SkillKey,
  Structure,
  StructureType,
  TerrainType,
  Tile,
  TraitId,
  WorkPriority,
  WorkType,
  WorldState,
} from '../types/game';

export function generateDefaultCrew(seed: number): NewGameConfig['crew'] {
  const rng = new SeededRng(seed + 911);
  const roles: Array<Exclude<ColonistRole, 'Golem'>> = ['Artificer', 'Knight', 'Alchemist', 'Pioneer'];
  const usedNames = new Set<string>();

  return roles.map((role) => {
    let name = rng.pick(COLONIST_NAMES);
    let guard = 0;
    while (usedNames.has(name) && guard++ < 30) {
      name = rng.pick(COLONIST_NAMES);
    }
    usedNames.add(name);

    const t1 = rng.pick(ALL_TRAITS);
    let t2 = rng.pick(ALL_TRAITS);
    if (t2 === t1) t2 = ALL_TRAITS[(ALL_TRAITS.indexOf(t1) + 1) % ALL_TRAITS.length];
    return { name, role, traits: [t1, t2] };
  });
}

function defaultPrioritiesForRole(role: ColonistRole): Record<WorkType, WorkPriority> {
  if (role === 'Artificer') {
    return {
      tend: 2,
      fuel: 1,
      construct: 1,
      mine: 3,
      chop: 3,
      farm: 4,
      cook: 3,
      craft: 1,
      research: 2,
      haul: 3,
      guard: 3,
    };
  }
  if (role === 'Knight') {
    return {
      tend: 2,
      fuel: 2,
      construct: 2,
      mine: 2,
      chop: 2,
      farm: 4,
      cook: 4,
      craft: 3,
      research: 0,
      haul: 2,
      guard: 1,
    };
  }
  if (role === 'Alchemist') {
    return {
      tend: 1,
      fuel: 2,
      construct: 3,
      mine: 4,
      chop: 4,
      farm: 2,
      cook: 2,
      craft: 1,
      research: 1,
      haul: 3,
      guard: 3,
    };
  }
  if (role === 'Golem') {
    return {
      tend: 0,
      fuel: 1,
      construct: 1,
      mine: 1,
      chop: 1,
      farm: 2,
      cook: 0,
      craft: 2,
      research: 0,
      haul: 1,
      guard: 1,
    };
  }
  // Pioneer
  return {
    tend: 2,
    fuel: 2,
    construct: 2,
    mine: 1,
    chop: 1,
    farm: 1,
    cook: 1,
    craft: 3,
    research: 3,
    haul: 1,
    guard: 2,
  };
}

export function createColonistEntity(
  id: string,
  name: string,
  role: ColonistRole,
  x: number,
  y: number,
  traits: TraitId[],
  rng: SeededRng
): Colonist {
  const isGolem = role === 'Golem';
  const base = (): number => rng.int(3, 6);
  const skills: Record<SkillKey, number> = {
    construction: base(),
    mining: base(),
    farming: base(),
    cooking: base(),
    crafting: base(),
    alchemy: base(),
    combat: base(),
    medical: base(),
  };

  if (role === 'Artificer') {
    skills.construction += 5;
    skills.crafting += 5;
    skills.mining += 2;
  } else if (role === 'Knight') {
    skills.combat += 6;
    skills.construction += 2;
    skills.mining += 2;
  } else if (role === 'Alchemist') {
    skills.alchemy += 6;
    skills.medical += 5;
    skills.farming += 2;
  } else if (role === 'Pioneer') {
    skills.farming += 5;
    skills.cooking += 4;
    skills.mining += 4;
    skills.combat += 2;
  } else if (role === 'Golem') {
    skills.construction = 9;
    skills.mining = 10;
    skills.combat = 10;
    skills.crafting = 7;
  }

  if (traits.includes('BrassHanded')) {
    skills.construction += 2;
    skills.crafting += 2;
  }
  if (traits.includes('ArcaneSensitive')) {
    skills.alchemy += 2;
  }

  const weaponId =
    role === 'Knight'
      ? 'knight_sword'
      : role === 'Alchemist'
      ? 'aether_wand'
      : role === 'Pioneer'
      ? 'hunting_bow'
      : role === 'Golem'
      ? 'golem_fist'
      : 'iron_wrench';

  const armorId =
    role === 'Knight'
      ? 'knight_mail'
      : role === 'Artificer'
      ? 'artificer_apron'
      : role === 'Alchemist'
      ? 'alchemist_cloak'
      : role === 'Golem'
      ? 'golem_chassis'
      : 'frontier_coat';

  return {
    id,
    name,
    role,
    isGolem,
    x,
    y,
    facing: 's',
    path: [],
    hp: isGolem ? 180 : 100,
    maxHp: isGolem ? 180 : 100,
    bleeding: 0,
    hunger: 92,
    rest: 90,
    warmth: 92,
    mood: traits.includes('Optimist') ? 82 : 74,
    aetherCharge: 100,
    thoughts: [],
    mentalBreak: 'none',
    mentalBreakTimer: 0,
    skills,
    traits,
    priorities: defaultPrioritiesForRole(role),
    weaponId,
    armorId,
    drafted: false,
    draftTarget: null,
    attackTargetId: null,
    attackCooldown: 0,
    job: null,
    onExpedition: false,
    alive: true,
    animTime: rng.range(0, 6),
    hitFlash: 0,
    swingTimer: 0,
  };
}

function makeStructure(id: string, type: StructureType, x: number, y: number, built = true): Structure {
  const def = STRUCTURE_DEFS[type];
  return {
    id,
    type,
    x,
    y,
    hp: def.maxHp,
    maxHp: def.maxHp,
    built,
    buildProgress: built ? def.buildWork : 0,
    buildWork: def.buildWork,
    fuel: def.maxFuel ? Math.round(def.maxFuel * 0.8) : 0,
    maxFuel: def.maxFuel ?? 0,
    powered: false,
    networkId: 0,
    fireCooldown: 0,
    hitFlash: 0,
  };
}

export function createNewWorld(config: NewGameConfig): WorldState {
  const rng = new SeededRng(config.seed);
  const width = MAP_WIDTH;
  const height = MAP_HEIGHT;
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);

  const tiles: Tile[] = [];
  const riverCenterOffset = rng.range(-4, 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distCenter = Math.hypot(x - cx, y - cy);
      const n1 = valueNoise2D(x * 0.12, y * 0.12, config.seed);
      const n2 = valueNoise2D(x * 0.25, y * 0.25, config.seed + 77);

      // Winding frontier river passing east-southeast of the camp (x ~ cx + 11..15)
      const riverX = cx + 12 + riverCenterOffset * 0.35 + Math.sin(y * 0.16 + config.seed * 0.1) * 3.5;
      const distRiver = Math.abs(x - riverX);

      let terrain: TerrainType = 'grass';
      if (distRiver < 1.35) {
        // Leave a fordable shallow crossing near cy
        terrain = Math.abs(y - cy) < 2.2 ? 'water_shallow' : 'water_deep';
      } else if (distRiver < 2.4) {
        terrain = 'water_shallow';
      } else if (distRiver < 5.2 && n1 > 0.35) {
        terrain = 'fertile';
      } else if (distCenter < 6.5) {
        terrain = n2 > 0.65 ? 'dirt' : 'grass';
      } else if (n1 > 0.72) {
        terrain = 'stone';
      } else if (n1 < 0.34) {
        terrain = 'grass_lush';
      } else if (n2 < 0.22) {
        terrain = 'dirt';
      }

      tiles.push({
        x,
        y,
        terrain,
        floor: 'none',
        zone: 'none',
        order: 'none',
        prop: 'none',
        propHp: 0,
        propGrowth: 0,
        structureId: null,
        roomId: 0,
        tempC: 16,
      });
    }
  }

  // Stamp Ancient Ruins at the northwest corner edge
  const ruinX = 8;
  const ruinY = 8;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const tx = ruinX + dx;
      const ty = ruinY + dy;
      if (!inBounds(tx, ty, width, height)) continue;
      const t = tiles[tileIndex(tx, ty, width)];
      if (t.terrain !== 'water_deep') {
        t.terrain = 'ruin_stone';
      }
      if ((Math.abs(dx) === 3 && Math.abs(dy) === 3) || (Math.abs(dx) === 2 && dy === -2)) {
        t.prop = 'ruin_pillar';
        t.propHp = 120;
      }
    }
  }
  tiles[tileIndex(ruinX, ruinY, width)].prop = 'ruin_monolith';
  tiles[tileIndex(ruinX, ruinY, width)].propHp = 160;

  // Populate forests, berry bushes, and mineral veins outside the starting camp clearing
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const t = tiles[tileIndex(x, y, width)];
      if (t.prop !== 'none') continue;
      if (t.terrain === 'water_deep' || t.terrain === 'water_shallow' || t.terrain === 'ruin_stone') continue;

      const distCenter = Math.hypot(x - cx, y - cy);
      if (distCenter < 7.5) continue;

      const roll = rng.next();
      if (t.terrain === 'stone') {
        if (roll < 0.14) {
          t.prop = 'vein_coal';
          t.propHp = 85;
        } else if (roll < 0.26) {
          t.prop = 'vein_iron';
          t.propHp = 95;
        } else if (roll < 0.33) {
          t.prop = 'vein_aether';
          t.propHp = 110;
        }
      } else if (t.terrain === 'grass' || t.terrain === 'grass_lush') {
        if (roll < 0.16) {
          t.prop = rng.next() < 0.65 ? 'tree_pine' : 'tree_oak';
          t.propHp = 55;
        } else if (roll < 0.185) {
          t.prop = 'berry_bush';
          t.propHp = 30;
          t.propGrowth = 1;
        }
      }
    }
  }

  // Guarantee accessible nearby veins (Coal, Iron, Aether) within 8–12 tiles of camp
  const guaranteedVeins: Array<{ dx: number; dy: number; prop: 'vein_coal' | 'vein_iron' | 'vein_aether' }> = [
    { dx: -9, dy: -3, prop: 'vein_coal' },
    { dx: -8, dy: -3, prop: 'vein_coal' },
    { dx: -9, dy: 4, prop: 'vein_iron' },
    { dx: -8, dy: 5, prop: 'vein_iron' },
    { dx: 4, dy: -9, prop: 'vein_aether' },
    { dx: 5, dy: -9, prop: 'vein_aether' },
    { dx: -4, dy: 9, prop: 'vein_aether' },
  ];
  for (const gv of guaranteedVeins) {
    const tx = cx + gv.dx;
    const ty = cy + gv.dy;
    if (inBounds(tx, ty, width, height)) {
      const t = tiles[tileIndex(tx, ty, width)];
      t.terrain = 'stone';
      t.prop = gv.prop;
      t.propHp = 95;
    }
  }

  // Ensure nearby trees for easy timber
  const starterTrees = [
    [-7, -6], [-6, -7], [7, -6], [-7, 7], [6, 7], [7, 6], [-8, 1], [3, 8],
  ];
  for (const [dx, dy] of starterTrees) {
    const tx = cx + dx;
    const ty = cy + dy;
    if (inBounds(tx, ty, width, height)) {
      const t = tiles[tileIndex(tx, ty, width)];
      if (t.terrain !== 'water_deep' && t.terrain !== 'water_shallow' && t.prop === 'none') {
        t.prop = (dx + dy) % 2 === 0 ? 'tree_pine' : 'tree_oak';
        t.propHp = 55;
      }
    }
  }

  // Place starter structures around the working Royal Aether-Steam Boiler
  const structures: Record<string, Structure> = {};
  const placeStarter = (id: string, type: StructureType, x: number, y: number) => {
    const s = makeStructure(id, type, x, y, true);
    structures[id] = s;
    const t = tiles[tileIndex(x, y, width)];
    t.structureId = id;
    t.prop = 'none';
    if (t.terrain === 'water_deep' || t.terrain === 'water_shallow') t.terrain = 'dirt';
  };

  placeStarter('s_royal_boiler', 'royal_boiler', cx, cy);
  placeStarter('s_pipe_1', 'copper_pipe', cx + 1, cy);
  placeStarter('s_pipe_2', 'copper_pipe', cx + 2, cy);
  placeStarter('s_lantern_1', 'arc_lantern', cx + 2, cy - 1);
  placeStarter('s_forge_1', 'steam_forge', cx + 3, cy);
  placeStarter('s_campfire_1', 'campfire', cx - 2, cy + 1);
  placeStarter('s_table_1', 'dining_table', cx - 2, cy - 2);
  placeStarter('s_desk_1', 'research_desk', cx - 1, cy - 3);

  // Lay stone flagstones under the boiler pad
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 3; dx++) {
      const t = tiles[tileIndex(cx + dx, cy + dy, width)];
      if (t) t.floor = 'stone_floor';
    }
  }

  // Starter stockpile zone & supply crates to the southwest
  for (let dy = 2; dy <= 4; dy++) {
    for (let dx = -4; dx <= -2; dx++) {
      const t = tiles[tileIndex(cx + dx, cy + dy, width)];
      t.zone = 'stockpile';
      t.floor = 'wood_floor';
    }
  }
  tiles[tileIndex(cx - 4, cy + 2, width)].prop = 'supply_crate';
  tiles[tileIndex(cx - 3, cy + 2, width)].prop = 'supply_crate';

  // Starter small growing zone for wheat on fertile/grass tiles
  for (let dy = 3; dy <= 4; dy++) {
    for (let dx = 1; dx <= 3; dx++) {
      const t = tiles[tileIndex(cx + dx, cy + dy, width)];
      if (t.terrain !== 'water_deep' && t.terrain !== 'water_shallow') {
        t.terrain = 'fertile';
        t.zone = 'grow_wheat';
        t.prop = 'crop_wheat';
        t.propGrowth = 0.45;
      }
    }
  }

  // Spawn 4 colonists on open walkable tiles around the Royal Boiler
  const spawnOffsets = [
    { dx: -1, dy: 2 },
    { dx: 1, dy: 2 },
    { dx: -3, dy: 0 },
    { dx: 0, dy: -2 },
  ];
  const colonists: Colonist[] = config.crew.slice(0, 4).map((member, idx) => {
    const off = spawnOffsets[idx] ?? { dx: 0, dy: 2 };
    return createColonistEntity(
      `col_${idx + 1}`,
      member.name,
      member.role,
      cx + off.dx,
      cy + off.dy,
      member.traits,
      rng
    );
  });

  const mult = config.difficulty === 'frontier' ? 1.35 : config.difficulty === 'ironclad' ? 0.78 : 1.0;

  const ruinSites: RuinSite[] = [
    {
      id: 'ruin_sunken_watch',
      nameKey: 'ruin.sunken_watch',
      threat: 'low',
      distanceDays: 1,
      xPct: 26,
      yPct: 30,
      explored: false,
      hasRelic: true,
      silverReward: 110,
      aetherReward: 14,
    },
    {
      id: 'ruin_brass_vault',
      nameKey: 'ruin.brass_vault',
      threat: 'medium',
      distanceDays: 2,
      xPct: 72,
      yPct: 24,
      explored: false,
      hasRelic: true,
      silverReward: 185,
      aetherReward: 22,
    },
    {
      id: 'ruin_rune_sanctum',
      nameKey: 'ruin.rune_sanctum',
      threat: 'medium',
      distanceDays: 2,
      xPct: 64,
      yPct: 72,
      explored: false,
      hasRelic: true,
      silverReward: 210,
      aetherReward: 28,
    },
    {
      id: 'ruin_ashen_citadel',
      nameKey: 'ruin.ashen_citadel',
      threat: 'high',
      distanceDays: 3,
      xPct: 22,
      yPct: 76,
      explored: false,
      hasRelic: true,
      silverReward: 320,
      aetherReward: 40,
    },
  ];

  const world: WorldState = {
    version: 1,
    colonyName: config.colonyName.trim() || 'Aetherstead Outpost',
    seed: config.seed,
    storyteller: config.storyteller,
    difficulty: config.difficulty,
    width,
    height,
    tickCount: 0,
    day: 1,
    hour: 8.5, // Crisp morning sunlight on Day 1
    season: 'Spring',
    dayInSeason: 1,
    weather: 'Clear',
    weatherTimerHours: 14,
    outdoorTempC: 16,
    tiles,
    rooms: {},
    structures,
    colonists,
    enemies: [],
    projectiles: [],
    resources: {
      timber: Math.round(95 * mult),
      stone: Math.round(70 * mult),
      coal: Math.round(48 * mult),
      iron: Math.round(58 * mult),
      aether: Math.round(28 * mult),
      rations: Math.round(36 * mult),
      stew: Math.round(6 * mult),
      herbs: Math.round(14 * mult),
      silver: Math.round(160 * mult),
      relics: 0,
      elixirs: 3,
      tonics: 2,
      grenades: 2,
    },
    weaponStock: {},
    armorStock: {},
    power: {
      steamSupply: 0,
      steamDemand: 0,
      steamRatio: 1,
      aetherSupply: 0,
      aetherDemand: 0,
      aetherRatio: 1,
      boilerFuelPct: 80,
    },
    unlockedTechs: [],
    activeTechId: 'steam_heating',
    techProgress: {},
    craftBills: [
      { id: 'bill_starter_stew', recipeId: 'cook_stew', remaining: 2, progress: 0 },
    ],
    factions: {
      iron_cog: { id: 'iron_cog', relation: 25, hostile: false, lastTradeDay: 0 },
      pale_rune: { id: 'pale_rune', relation: 5, hostile: false, lastTradeDay: 0 },
      sky_corsair: { id: 'sky_corsair', relation: -65, hostile: true, lastTradeDay: 0 },
    },
    ruinSites,
    activeExpedition: null,
    merchant: {
      active: false,
      factionId: 'iron_cog',
      hoursRemaining: 0,
      x: cx,
      y: cy - 8,
      offers: [],
    },
    letters: [
      {
        id: 'letter_welcome',
        kind: 'info',
        titleKey: 'letter.welcome.title',
        bodyKey: 'letter.welcome.body',
        params: { colony: config.colonyName.trim() || 'Aetherstead Outpost' },
        day: 1,
        jumpTo: { x: cx, y: cy },
        read: false,
      },
    ],
    endgameState: 'none',
    endgameCountdownHours: 0,
    endlessMode: false,
    chronicle: {
      daysSurvived: 1,
      raidsRepelled: 0,
      structuresBuilt: 0,
      expeditionsCompleted: 0,
      enemiesDefeated: 0,
      golemsCrafted: 0,
      fallenColonists: [],
      heroColonist: colonists[0]?.name ?? 'Aldric Vance',
    },
    objectives: {
      pipeConnected: false,
      roomAndBedBuilt: false,
      workAdjusted: false,
      researchStarted: false,
      expeditionLaunched: false,
    },
    storytellerCooldownHours: config.storyteller === 'vex' ? 10 : config.storyteller === 'rowan' ? 26 : 16,
    nextRaidHours: config.storyteller === 'rowan' ? 54 : config.storyteller === 'vex' ? 28 : 38,
    merchantCooldownHours: 22,
  };

  recomputePowerNetworks(world);
  recomputeRoomsAndTemperature(world);
  return world;
}
