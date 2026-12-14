export type Language = 'en' | 'id';

export type GameScreen = 'title' | 'playing' | 'paused' | 'gameover';

export type SimSpeed = 0 | 1 | 2 | 3;

export type Difficulty = 'frontier' | 'standard' | 'ironclad';

export type StorytellerId = 'aurelia' | 'rowan' | 'vex';

export type Season = 'Spring' | 'Summer' | 'Autumn' | 'Winter';

export type WeatherType = 'Clear' | 'Rain' | 'ColdSnap' | 'Snowstorm' | 'AetherStorm';

export type TerrainType =
  | 'grass'
  | 'grass_lush'
  | 'dirt'
  | 'stone'
  | 'fertile'
  | 'water_shallow'
  | 'water_deep'
  | 'ruin_stone';

export type FloorType = 'none' | 'wood_floor' | 'stone_floor';

export type ZoneType = 'none' | 'stockpile' | 'grow_wheat' | 'grow_herbs';

export type OrderType = 'none' | 'chop' | 'mine' | 'harvest' | 'deconstruct';

export type NaturalPropType =
  | 'none'
  | 'tree_pine'
  | 'tree_oak'
  | 'vein_coal'
  | 'vein_iron'
  | 'vein_aether'
  | 'ruin_pillar'
  | 'ruin_monolith'
  | 'berry_bush'
  | 'crop_wheat'
  | 'crop_herbs'
  | 'supply_crate';

export type StructureType =
  | 'royal_boiler'
  | 'brass_boiler'
  | 'aether_condenser'
  | 'copper_pipe'
  | 'wall_timber'
  | 'wall_stone'
  | 'gate_door'
  | 'barricade'
  | 'bed'
  | 'dining_table'
  | 'campfire'
  | 'hearth_kitchen'
  | 'steam_radiator'
  | 'arc_lantern'
  | 'steam_forge'
  | 'alchemy_lab'
  | 'research_desk'
  | 'steam_turret'
  | 'spike_trap'
  | 'aether_trap'
  | 'skyship_drydock'
  | 'citadel_beacon';

export type ResourceKey =
  | 'timber'
  | 'stone'
  | 'coal'
  | 'iron'
  | 'aether'
  | 'rations'
  | 'stew'
  | 'herbs'
  | 'silver'
  | 'relics'
  | 'elixirs'
  | 'tonics'
  | 'grenades';

export type ResourceMap = Record<ResourceKey, number>;

export type ColonistRole = 'Artificer' | 'Knight' | 'Alchemist' | 'Pioneer' | 'Golem';

export type SkillKey =
  | 'construction'
  | 'mining'
  | 'farming'
  | 'cooking'
  | 'crafting'
  | 'alchemy'
  | 'combat'
  | 'medical';

export type TraitId =
  | 'BrassHanded'
  | 'ArcaneSensitive'
  | 'Stoic'
  | 'Pyromaniac'
  | 'NightOwl'
  | 'Optimist'
  | 'Gourmand'
  | 'IronWill';

export type WorkType =
  | 'tend'
  | 'fuel'
  | 'construct'
  | 'mine'
  | 'chop'
  | 'farm'
  | 'cook'
  | 'craft'
  | 'research'
  | 'haul'
  | 'guard';

export type WorkPriority = 0 | 1 | 2 | 3 | 4;

export type MentalBreakType = 'none' | 'sad_wander' | 'hide_room' | 'tantrum' | 'aether_frenzy';

export type FacingDir = 'n' | 's' | 'e' | 'w';

export interface ThoughtModifier {
  id: string;
  value: number;
}

export interface ColonistJob {
  type:
    | 'idle'
    | 'eat'
    | 'sleep'
    | 'warm'
    | 'tend'
    | 'fuel'
    | 'construct'
    | 'mine'
    | 'chop'
    | 'farm'
    | 'cook'
    | 'craft'
    | 'research'
    | 'haul'
    | 'guard'
    | 'deconstruct'
    | 'recharge'
    | 'draft_move'
    | 'draft_attack'
    | 'mental_break';
  targetX: number;
  targetY: number;
  targetId?: string;
  progress: number;
  duration: number;
  recipeId?: string;
}

export interface Colonist {
  id: string;
  name: string;
  role: ColonistRole;
  isGolem: boolean;
  x: number;
  y: number;
  facing: FacingDir;
  path: Array<{ x: number; y: number }>;
  hp: number;
  maxHp: number;
  bleeding: number;
  hunger: number; // 0..100 (100 full)
  rest: number; // 0..100 (100 rested)
  warmth: number; // 0..100 (100 warm)
  mood: number; // 0..100
  aetherCharge: number; // 0..100 for golems
  thoughts: ThoughtModifier[];
  mentalBreak: MentalBreakType;
  mentalBreakTimer: number;
  skills: Record<SkillKey, number>;
  traits: TraitId[];
  priorities: Record<WorkType, WorkPriority>;
  weaponId: string;
  armorId: string;
  drafted: boolean;
  draftTarget: { x: number; y: number } | null;
  attackTargetId: string | null;
  attackCooldown: number;
  job: ColonistJob | null;
  onExpedition: boolean;
  alive: boolean;
  animTime: number;
  hitFlash: number;
  swingTimer: number;
}

export type EnemyKind =
  | 'sky_corsair'
  | 'iron_merc'
  | 'pale_cultist'
  | 'arcane_wolf'
  | 'ruin_guardian';

export type EnemyPolicy =
  | 'ranged_kiter'
  | 'shield_charger'
  | 'arcane_caster'
  | 'pack_flanker'
  | 'heavy_juggernaut';

export interface Enemy {
  id: string;
  kind: EnemyKind;
  policy: EnemyPolicy;
  factionId: FactionId | 'wild';
  x: number;
  y: number;
  facing: FacingDir;
  path: Array<{ x: number; y: number }>;
  hp: number;
  maxHp: number;
  damage: number;
  range: number;
  speed: number;
  attackCooldown: number;
  windupTimer: number;
  windupMax: number;
  targetId: string | null;
  targetPos: { x: number; y: number } | null;
  animTime: number;
  hitFlash: number;
  koTimer: number; // >0 means playing KO dissolve animation
  alive: boolean;
}

export interface Projectile {
  id: string;
  kind: 'musket' | 'bolt' | 'arcane' | 'turret' | 'slash' | 'grenade';
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number;
  speed: number;
  damage: number;
  fromEnemy: boolean;
  targetId?: string;
}

export interface Structure {
  id: string;
  type: StructureType;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  built: boolean;
  buildProgress: number;
  buildWork: number;
  fuel: number;
  maxFuel: number;
  powered: boolean;
  networkId: number;
  fireCooldown: number;
  usedById?: string;
  hitFlash: number;
}

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  floor: FloorType;
  zone: ZoneType;
  order: OrderType;
  prop: NaturalPropType;
  propHp: number;
  propGrowth: number; // 0..1 for crops/berries
  structureId: string | null;
  roomId: number; // 0 = outdoors, >0 = indoor room
  tempC: number;
}

export interface RoomInfo {
  id: number;
  tileCount: number;
  tempC: number;
  lit: boolean;
}

export interface PowerNetworkSummary {
  steamSupply: number;
  steamDemand: number;
  steamRatio: number; // 0..1
  aetherSupply: number;
  aetherDemand: number;
  aetherRatio: number; // 0..1
  boilerFuelPct: number;
}

export interface TechDef {
  id: string;
  tier: 1 | 2 | 3 | 4;
  cost: number;
  prereqs: string[];
  unlocks: string[];
}

export interface CraftRecipe {
  id: string;
  station: 'hearth_kitchen' | 'steam_forge' | 'alchemy_lab';
  cost: Partial<ResourceMap>;
  work: number;
  techRequired?: string;
  outputResource?: ResourceKey;
  outputAmount?: number;
  outputWeaponId?: string;
  outputArmorId?: string;
  spawnGolem?: boolean;
}

export interface CraftBill {
  id: string;
  recipeId: string;
  remaining: number;
  progress: number;
}

export interface WeaponDef {
  id: string;
  damage: number;
  range: number;
  cooldown: number;
  kind: 'melee' | 'crossbow' | 'musket' | 'arcane';
  value: number;
}

export interface ArmorDef {
  id: string;
  defense: number; // damage reduction 0..0.55
  warmthBonus: number;
  value: number;
}

export type FactionId = 'iron_cog' | 'pale_rune' | 'sky_corsair';

export interface FactionState {
  id: FactionId;
  relation: number; // -100..100
  hostile: boolean;
  lastTradeDay: number;
}

export interface RuinSite {
  id: string;
  nameKey: string;
  threat: 'low' | 'medium' | 'high';
  distanceDays: number;
  xPct: number;
  yPct: number;
  explored: boolean;
  hasRelic: boolean;
  silverReward: number;
  aetherReward: number;
}

export interface ActiveExpedition {
  id: string;
  siteId: string;
  colonistIds: string[];
  phase: 'traveling' | 'event' | 'returning';
  progress: number; // 0..1
  durationHours: number;
  eventKind: 'vault_lock' | 'rune_altar' | 'ambush';
  resolvedOutcome?: string;
}

export interface TradeOffer {
  resource: ResourceKey;
  stock: number;
  buyPrice: number;
  sellPrice: number;
}

export interface MerchantAirship {
  active: boolean;
  factionId: FactionId;
  hoursRemaining: number;
  x: number;
  y: number;
  offers: TradeOffer[];
}

export type LetterKind = 'info' | 'trade' | 'opportunity' | 'threat' | 'critical';

export interface EventLetter {
  id: string;
  kind: LetterKind;
  titleKey: string;
  bodyKey: string;
  params?: Record<string, string | number>;
  day: number;
  jumpTo?: { x: number; y: number };
  read: boolean;
  actionType?: 'accept_wanderer' | 'open_trade' | 'open_map';
  actionResolved?: boolean;
}

export type ToolMode =
  | { kind: 'select' }
  | { kind: 'build'; structureType: StructureType }
  | { kind: 'floor'; floorType: FloorType }
  | { kind: 'order'; orderType: OrderType }
  | { kind: 'zone'; zoneType: ZoneType };

export type EndgameState =
  | 'none'
  | 'skyship_charging'
  | 'beacon_charging'
  | 'victory_skyship'
  | 'victory_beacon'
  | 'defeat';

export interface ChronicleStats {
  daysSurvived: number;
  raidsRepelled: number;
  structuresBuilt: number;
  expeditionsCompleted: number;
  enemiesDefeated: number;
  golemsCrafted: number;
  fallenColonists: string[];
  heroColonist: string;
}

export interface StarterObjectives {
  pipeConnected: boolean;
  roomAndBedBuilt: boolean;
  workAdjusted: boolean;
  researchStarted: boolean;
  expeditionLaunched: boolean;
}

export interface NewGameConfig {
  colonyName: string;
  storyteller: StorytellerId;
  seed: number;
  difficulty: Difficulty;
  crew: Array<{
    name: string;
    role: Exclude<ColonistRole, 'Golem'>;
    traits: TraitId[];
  }>;
}

export interface WorldState {
  version: number;
  colonyName: string;
  seed: number;
  storyteller: StorytellerId;
  difficulty: Difficulty;
  width: number;
  height: number;
  tickCount: number;
  day: number;
  hour: number; // 0..24
  season: Season;
  dayInSeason: number; // 1..15
  weather: WeatherType;
  weatherTimerHours: number;
  outdoorTempC: number;
  tiles: Tile[];
  rooms: Record<number, RoomInfo>;
  structures: Record<string, Structure>;
  colonists: Colonist[];
  enemies: Enemy[];
  projectiles: Projectile[];
  resources: ResourceMap;
  weaponStock: Record<string, number>;
  armorStock: Record<string, number>;
  power: PowerNetworkSummary;
  unlockedTechs: string[];
  activeTechId: string | null;
  techProgress: Record<string, number>;
  craftBills: CraftBill[];
  factions: Record<FactionId, FactionState>;
  ruinSites: RuinSite[];
  activeExpedition: ActiveExpedition | null;
  merchant: MerchantAirship;
  letters: EventLetter[];
  endgameState: EndgameState;
  endgameCountdownHours: number;
  endlessMode: boolean;
  chronicle: ChronicleStats;
  objectives: StarterObjectives;
  storytellerCooldownHours: number;
  nextRaidHours: number;
  merchantCooldownHours: number;
  cameraHint?: { x: number; y: number };
}

export interface AudioEvent {
  type:
    | 'chop'
    | 'mine'
    | 'build'
    | 'musket'
    | 'arcane'
    | 'slash'
    | 'raid_horn'
    | 'trade_chime'
    | 'letter'
    | 'steam'
    | 'victory'
    | 'click';
  x?: number;
  y?: number;
}
