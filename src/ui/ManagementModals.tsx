import React, { useState } from 'react';
import {
  Check,
  Compass,
  Download,
  Lock,
  Minus,
  Plus,
  Send,
  Ship,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations';
import { ALL_WORK_TYPES, CRAFT_RECIPES, TECH_TREE } from '../sim/catalog';
import { hasResources, isTechUnlocked, listSaveSlots } from '../sim/engine';
import type { ActiveModal } from './BottomDock';
import type {
  FactionId,
  GameScreen,
  Language,
  ResourceKey,
  StorytellerId,
  WorkType,
  WorldState,
} from '../types/game';

interface ManagementModalsProps {
  world: WorldState;
  lang: Language;
  screen: GameScreen;
  activeModal: ActiveModal;
  onCloseModal: () => void;
  onCyclePriority: (colonistId: string, work: WorkType) => void;
  onSelectTech: (techId: string) => void;
  onAddCraftBill: (recipeId: string, delta: number) => void;
  onLaunchExpedition: (siteId: string, colonistIds: string[]) => string | null;
  onResolveExpedition: (choice: 'careful' | 'bold' | 'arcane') => void;
  onGiftFaction: (factionId: FactionId, res: 'silver' | 'aether') => void;
  onCallAirship: (factionId: FactionId) => void;
  onTrade: (res: ResourceKey, action: 'buy' | 'sell', amount: number) => void;
  onSaveSlot: (slotId: string) => boolean;
  onLoadSlot: (slotId: string) => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  onChangeStoryteller: (st: StorytellerId) => void;
  onResumePause: () => void;
  onReturnTitle: () => void;
  onContinueEndless: () => void;
}

export const ManagementModals: React.FC<ManagementModalsProps> = ({
  world,
  lang,
  screen,
  activeModal,
  onCloseModal,
  onCyclePriority,
  onSelectTech,
  onAddCraftBill,
  onLaunchExpedition,
  onResolveExpedition,
  onGiftFaction,
  onCallAirship,
  onTrade,
  onSaveSlot,
  onLoadSlot,
  onExportJson,
  onImportJson,
  onChangeStoryteller,
  onResumePause,
  onReturnTitle,
  onContinueEndless,
}) => {
  const [selectedSiteId, setSelectedSiteId] = useState<string>(world.ruinSites[0]?.id ?? '');
  const [squadIds, setSquadIds] = useState<string[]>([]);
  const [expError, setExpError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const isVictoryOrDefeat =
    screen === 'gameover' ||
    world.endgameState === 'victory_skyship' ||
    world.endgameState === 'victory_beacon' ||
    world.endgameState === 'defeat';

  if (isVictoryOrDefeat) {
    const isDefeat = world.endgameState === 'defeat';
    const heading =
      world.endgameState === 'victory_skyship'
        ? t(lang, 'chronicle.victorySkyship')
        : world.endgameState === 'victory_beacon'
        ? t(lang, 'chronicle.victoryBeacon')
        : t(lang, 'chronicle.defeat');

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 pointer-events-auto">
        <div className="brass-panel rounded-lg w-full max-w-lg p-6 space-y-5">
          <div className="flex items-center gap-3">
            <Trophy className={`w-8 h-8 ${isDefeat ? 'text-[#eb5959]' : 'text-[#e5b869]'}`} />
            <div>
              <h2 className="font-display text-2xl font-bold text-[#f4e7cb]">{heading}</h2>
              <p className="text-xs text-[#b6ab96]">{world.colonyName}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {[
              [t(lang, 'chronicle.days'), world.chronicle.daysSurvived],
              [t(lang, 'chronicle.raids'), world.chronicle.raidsRepelled],
              [t(lang, 'chronicle.built'), world.chronicle.structuresBuilt],
              [t(lang, 'chronicle.expeditions'), world.chronicle.expeditionsCompleted],
              [t(lang, 'chronicle.defeated'), world.chronicle.enemiesDefeated],
              [t(lang, 'chronicle.golems'), world.chronicle.golemsCrafted],
            ].map(([lbl, val]) => (
              <div key={String(lbl)} className="brass-card rounded p-3">
                <div className="text-[11px] text-[#a89d8a]">{lbl}</div>
                <div className="text-xl font-mono-num font-bold text-[#f4e7cb] mt-0.5">{val}</div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#b9893d]/25">
            {!isDefeat && (
              <button
                type="button"
                onClick={onContinueEndless}
                className="brass-btn-primary px-4 py-2 rounded text-xs"
              >
                {t(lang, 'chronicle.continueEndless')}
              </button>
            )}
            <button
              type="button"
              data-start="true"
              onClick={onReturnTitle}
              className="brass-btn px-4 py-2 rounded text-xs"
            >
              {t(lang, 'chronicle.newGame')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Pause Modal
  if (screen === 'paused') {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 pointer-events-auto">
        <div className="brass-panel rounded-lg w-full max-w-md p-6 space-y-4">
          <h2 className="font-display text-2xl font-bold text-[#f4e7cb]">{t(lang, 'pause.title')}</h2>

          <div>
            <span className="block text-xs text-[#b6ab96] mb-1.5">{t(lang, 'pause.storyteller')}</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(['aurelia', 'rowan', 'vex'] as StorytellerId[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onChangeStoryteller(st)}
                  className={`px-2 py-1.5 rounded text-xs border ${
                    world.storyteller === st
                      ? 'brass-btn-active border-[#e5b869]'
                      : 'bg-[#12161f] border-[#b9893d]/30 text-[#b6ab96]'
                  }`}
                >
                  {t(lang, `storyteller.${st}.name`).split(' ').pop()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <button type="button" onClick={onResumePause} className="brass-btn-primary py-2 rounded text-sm">
              {t(lang, 'pause.resume')}
            </button>
            <button type="button" onClick={onReturnTitle} className="brass-btn py-2 rounded text-sm">
              {t(lang, 'pause.toTitle')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeModal === 'none') return null;

  const ModalShell: React.FC<{ title: string; wide?: boolean; children: React.ReactNode }> = ({
    title,
    wide,
    children,
  }) => (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onCloseModal();
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 pointer-events-auto"
    >
      <div className={`brass-panel rounded-lg w-full ${wide ? 'max-w-4xl' : 'max-w-2xl'} max-h-[82vh] flex flex-col`}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#b9893d]/25 shrink-0">
          <h2 className="font-display text-xl font-bold text-[#f4e7cb]">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onCloseModal}
            className="brass-btn p-1.5 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );

  // 1. WORK PRIORITY MATRIX (W)
  if (activeModal === 'work') {
    const living = world.colonists.filter((c) => c.alive);
    return (
      <ModalShell title={t(lang, 'nav.work')} wide>
        <p className="text-xs text-[#b6ab96] mb-3">{t(lang, 'work.hint')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#b9893d]/30 text-[#c7bca8]">
                <th className="text-left py-2 pr-3 font-semibold">{t(lang, 'work.colonist')}</th>
                {ALL_WORK_TYPES.map((w) => (
                  <th key={w} className="px-1.5 py-2 text-center font-medium">
                    {t(lang, `work.${w}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {living.map((col) => (
                <tr key={col.id} className="border-b border-[#b9893d]/15">
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <div className="font-semibold text-[#f4e7cb]">{col.name}</div>
                    <div className="text-[11px] text-[#58e1f0]">{t(lang, `role.${col.role}`)}</div>
                  </td>
                  {ALL_WORK_TYPES.map((w) => {
                    const p = col.priorities[w];
                    const cls =
                      p === 1
                        ? 'bg-[#2a4a2e] text-[#9ff5a8] border-[#5be37d]/60'
                        : p === 2
                        ? 'bg-[#2e3a1f] text-[#dce889] border-[#b8c94b]/50'
                        : p === 3
                        ? 'bg-[#362c1c] text-[#e8c682] border-[#b9893d]/45'
                        : p === 4
                        ? 'bg-[#292222] text-[#b89a9a] border-[#785c5c]/45'
                        : 'bg-[#12151d] text-[#565d6e] border-[#292e3b]';
                    return (
                      <td key={w} className="p-1 text-center">
                        <button
                          type="button"
                          aria-label={`${col.name} ${t(lang, `work.${w}`)} priority ${p || 'off'}`}
                          onClick={() => onCyclePriority(col.id, w)}
                          className={`w-8 h-8 rounded border font-mono-num font-bold transition-colors ${cls}`}
                        >
                          {p === 0 ? '—' : p}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ModalShell>
    );
  }

  // 2. RESEARCH TECH TREE (T)
  if (activeModal === 'research') {
    return (
      <ModalShell title={t(lang, 'nav.research')} wide>
        <div className="space-y-4">
          {([1, 2, 3, 4] as const).map((tier) => {
            const techs = TECH_TREE.filter((tc) => tc.tier === tier);
            return (
              <div key={tier}>
                <h3 className="text-xs font-semibold text-[#e5b869] mb-2">
                  {t(lang, 'tech.tier')} {tier}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {techs.map((tech) => {
                    const unlocked = world.unlockedTechs.includes(tech.id);
                    const active = world.activeTechId === tech.id;
                    const prereqsMet = tech.prereqs.every((p) => world.unlockedTechs.includes(p));
                    const prog = Math.min(tech.cost, Math.round(world.techProgress[tech.id] ?? 0));
                    const pct = Math.round((prog / tech.cost) * 100);

                    return (
                      <div
                        key={tech.id}
                        className={`rounded p-3 border flex flex-col justify-between gap-2 ${
                          unlocked
                            ? 'bg-[#172820] border-[#5be37d]/50'
                            : active
                            ? 'bg-[#122630] border-[#58e1f0]'
                            : 'brass-card'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="text-xs font-semibold text-[#f4e7cb]">
                              {t(lang, `tech.${tech.id}.name`)}
                            </div>
                            {unlocked ? (
                              <Check className="w-4 h-4 text-[#5be37d] shrink-0" />
                            ) : !prereqsMet ? (
                              <Lock className="w-3.5 h-3.5 text-[#8c8577] shrink-0" />
                            ) : null}
                          </div>
                          <p className="text-[11px] text-[#b6ab96] mt-1 leading-snug">
                            {t(lang, `tech.${tech.id}.desc`)}
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <div className="h-1.5 w-full bg-[#0d1016] rounded-xs overflow-hidden">
                            <div
                              className="h-full"
                              style={{
                                width: `${unlocked ? 100 : pct}%`,
                                backgroundColor: unlocked ? '#5be37d' : '#58e1f0',
                              }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono-num">
                            <span className="text-[#a89d8a]">{unlocked ? tech.cost : prog}/{tech.cost}</span>
                            {!unlocked && (
                              <button
                                type="button"
                                disabled={!prereqsMet || active}
                                onClick={() => onSelectTech(tech.id)}
                                className={`px-2 py-0.5 rounded text-[11px] font-sans ${
                                  active
                                    ? 'text-[#58e1f0]'
                                    : prereqsMet
                                    ? 'brass-btn-primary'
                                    : 'text-[#6c707d] cursor-not-allowed'
                                }`}
                              >
                                {active ? t(lang, 'tech.active') : prereqsMet ? t(lang, 'tech.select') : t(lang, 'tech.locked')}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </ModalShell>
    );
  }

  // 3. CRAFTING BILLS
  if (activeModal === 'craft') {
    const stations: Array<'hearth_kitchen' | 'steam_forge' | 'alchemy_lab'> = [
      'hearth_kitchen',
      'steam_forge',
      'alchemy_lab',
    ];
    return (
      <ModalShell title={t(lang, 'nav.craft')} wide>
        <div className="space-y-5">
          {stations.map((st) => {
            const recipes = CRAFT_RECIPES.filter((r) => r.station === st);
            return (
              <div key={st}>
                <h3 className="text-xs font-semibold text-[#e5b869] mb-2">{t(lang, `struct.${st}`)}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {recipes.map((rec) => {
                    const unlocked = isTechUnlocked(world, rec.techRequired);
                    const bill = world.craftBills.find((b) => b.recipeId === rec.id);
                    const queued = bill?.remaining ?? 0;
                    const affordable = hasResources(world.resources, rec.cost);
                    const costStr = Object.entries(rec.cost)
                      .map(([k, v]) => `${v} ${t(lang, `res.${k}`)}`)
                      .join(' · ');

                    return (
                      <div key={rec.id} className="brass-card rounded p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#f4e7cb] truncate">
                            {t(lang, `recipe.${rec.id}`)}
                          </div>
                          <div className={`text-[11px] font-mono-num mt-0.5 ${affordable ? 'text-[#b6ab96]' : 'text-[#eb7878]'}`}>
                            {costStr}
                          </div>
                        </div>
                        {unlocked ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Decrease ${rec.id}`}
                              onClick={() => onAddCraftBill(rec.id, -1)}
                              className="brass-btn p-1 rounded"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center font-mono-num text-xs font-bold text-[#e5b869]">
                              {queued}
                            </span>
                            <button
                              type="button"
                              aria-label={`Queue ${rec.id}`}
                              onClick={() => onAddCraftBill(rec.id, 1)}
                              className="brass-btn p-1 rounded"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#8c8577] shrink-0">
                            {t(lang, 'craft.requiresTech')}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </ModalShell>
    );
  }

  // 4. FRONTIER WORLD MAP & EXPEDITIONS (M)
  if (activeModal === 'map') {
    const selectedSite = world.ruinSites.find((s) => s.id === selectedSiteId) ?? world.ruinSites[0];
    const availableCols = world.colonists.filter((c) => c.alive && !c.onExpedition);
    const exp = world.activeExpedition;

    const toggleMember = (id: string) => {
      setSquadIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    return (
      <ModalShell title={t(lang, 'nav.map')} wide>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Stylized Parchment-and-Brass Frontier Map */}
          <div className="lg:col-span-3 relative rounded border border-[#b9893d]/55 bg-[#231d14] h-80 overflow-hidden">
            <svg viewBox="0 0 400 260" className="w-full h-full" aria-label="Frontier Map">
              {/* Parchment terrain contours */}
              <rect width="400" height="260" fill="#2a2217" />
              <path d="M0,180 Q110,150 210,190 T400,145" fill="none" stroke="#3c6e85" strokeWidth="8" opacity="0.65" />
              <path d="M40,40 Q180,90 340,55" fill="none" stroke="#5e4b32" strokeWidth="1.5" strokeDasharray="4 4" />
              <circle cx="200" cy="130" r="88" fill="none" stroke="#b9893d" strokeWidth="1" opacity="0.28" strokeDasharray="6 6" />
              {/* Colony center marker */}
              <g transform="translate(200,130)">
                <circle r="9" fill="#b47c2c" stroke="#fff2d6" strokeWidth="2" />
                <text y="22" textAnchor="middle" fill="#f4e7cb" fontSize="11" fontWeight="bold">
                  {world.colonyName}
                </text>
              </g>
              {/* Faction Strongholds */}
              <g transform="translate(330,118)">
                <rect x="-6" y="-6" width="12" height="12" fill="#c79546" />
                <text y="18" textAnchor="middle" fill="#e5c787" fontSize="9">{t(lang, 'faction.iron_cog.name')}</text>
              </g>
              <g transform="translate(82,145)">
                <polygon points="0,-7 7,6 -7,6" fill="#58e1f0" />
                <text y="18" textAnchor="middle" fill="#9decf7" fontSize="9">{t(lang, 'faction.pale_rune.name')}</text>
              </g>
              <g transform="translate(310,215)">
                <polygon points="0,-7 7,0 0,7 -7,0" fill="#eb5959" />
                <text y="18" textAnchor="middle" fill="#ffb0b0" fontSize="9">{t(lang, 'faction.sky_corsair.name')}</text>
              </g>
            </svg>

            {/* Clickable Ruin Pins */}
            {world.ruinSites.map((site) => (
              <button
                key={site.id}
                type="button"
                onClick={() => setSelectedSiteId(site.id)}
                style={{ left: `${site.xPct}%`, top: `${site.yPct}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded text-[11px] font-semibold border transition-colors ${
                  selectedSite?.id === site.id
                    ? 'aether-btn-active border-[#58e1f0]'
                    : 'bg-[#171b24]/95 border-[#b9893d]/60 text-[#f4e7cb] hover:border-[#e5b869]'
                }`}
              >
                <Compass className="w-3 h-3 inline mr-1 text-[#58e1f0]" />
                {t(lang, site.nameKey)}
              </button>
            ))}
          </div>

          {/* Right Expedition Panel */}
          <div className="lg:col-span-2 brass-card rounded p-3.5 flex flex-col justify-between gap-3">
            {exp ? (
              <div className="space-y-3">
                <div className="text-sm font-semibold text-[#58e1f0]">
                  {exp.phase === 'traveling'
                    ? t(lang, 'map.traveling')
                    : exp.phase === 'returning'
                    ? t(lang, 'map.returning')
                    : t(lang, 'map.eventTitle')}
                </div>

                {exp.phase === 'event' ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-[#d8ccb8] leading-relaxed">{t(lang, 'map.eventDesc')}</p>
                    <button
                      type="button"
                      onClick={() => onResolveExpedition('careful')}
                      className="brass-btn w-full py-2 px-3 rounded text-xs text-left"
                    >
                      {t(lang, 'map.choiceCareful')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveExpedition('bold')}
                      className="brass-btn w-full py-2 px-3 rounded text-xs text-left"
                    >
                      {t(lang, 'map.choiceBold')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveExpedition('arcane')}
                      className="brass-btn-primary w-full py-2 px-3 rounded text-xs text-left"
                    >
                      {t(lang, 'map.choiceArcane')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="h-2 bg-[#0d1016] rounded overflow-hidden">
                      <div className="h-full bg-[#58e1f0]" style={{ width: `${Math.round(exp.progress * 100)}%` }} />
                    </div>
                    <div className="text-xs font-mono-num text-[#b6ab96]">
                      {Math.round(exp.progress * 100)}%
                    </div>
                  </div>
                )}
              </div>
            ) : selectedSite ? (
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-[#f4e7cb]">{t(lang, selectedSite.nameKey)}</h3>
                  <div className="text-xs text-[#b6ab96] mt-0.5">
                    {t(lang, `map.threat.${selectedSite.threat}`)} · {selectedSite.distanceDays}d
                    {selectedSite.explored && ` · ${t(lang, 'map.explored')}`}
                  </div>
                  {selectedSite.hasRelic && (
                    <div className="text-xs text-[#58e1f0] mt-1">{t(lang, 'map.relicInside')}</div>
                  )}
                </div>

                <div>
                  <div className="text-xs text-[#b6ab96] mb-1.5">{t(lang, 'map.selectSquad')}</div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {availableCols.map((c) => {
                      const picked = squadIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleMember(c.id)}
                          className={`w-full px-2.5 py-1.5 rounded text-xs flex items-center justify-between border ${
                            picked
                              ? 'aether-btn-active border-[#58e1f0]'
                              : 'bg-[#12161f] border-[#b9893d]/25 text-[#d8ccb8]'
                          }`}
                        >
                          <span>{c.name}</span>
                          <span className="text-[11px] text-[#a89d8a]">{t(lang, `role.${c.role}`)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {expError && <div className="text-xs text-[#f07575]">{expError}</div>}

                <button
                  type="button"
                  disabled={squadIds.length === 0}
                  onClick={() => {
                    const err = onLaunchExpedition(selectedSite.id, squadIds);
                    if (err) setExpError(err);
                    else {
                      setExpError(null);
                      setSquadIds([]);
                    }
                  }}
                  className="brass-btn-primary w-full py-2 rounded text-xs flex items-center justify-center gap-1.5 disabled:opacity-45"
                >
                  <Send className="w-3.5 h-3.5" />
                  {t(lang, 'map.launch')} ({squadIds.length * 4} {t(lang, 'res.rations')})
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </ModalShell>
    );
  }

  // 5. FACTIONS & DIPLOMACY
  if (activeModal === 'factions') {
    const fids: FactionId[] = ['iron_cog', 'pale_rune', 'sky_corsair'];
    return (
      <ModalShell title={t(lang, 'nav.factions')}>
        <div className="space-y-3">
          {fids.map((fid) => {
            const f = world.factions[fid];
            const status = f.hostile ? t(lang, 'faction.hostile') : f.relation >= 40 ? t(lang, 'faction.allied') : t(lang, 'faction.neutral');
            return (
              <div key={fid} className="brass-card rounded p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#f4e7cb]">{t(lang, `faction.${fid}.name`)}</h3>
                    <p className="text-xs text-[#b6ab96] mt-0.5">{t(lang, `faction.${fid}.desc`)}</p>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className={`text-sm font-bold ${f.hostile ? 'text-[#f07575]' : f.relation >= 40 ? 'text-[#6ee08d]' : 'text-[#e5b869]'}`}>
                      {f.relation > 0 ? `+${f.relation}` : f.relation}
                    </div>
                    <div className="text-[11px] text-[#a89d8a]">{status}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={world.resources.silver < 60}
                    onClick={() => onGiftFaction(fid, 'silver')}
                    className="brass-btn px-2.5 py-1.5 rounded text-xs disabled:opacity-40"
                  >
                    {t(lang, 'faction.giftSilver')}
                  </button>
                  <button
                    type="button"
                    disabled={world.resources.aether < 12}
                    onClick={() => onGiftFaction(fid, 'aether')}
                    className="brass-btn px-2.5 py-1.5 rounded text-xs disabled:opacity-40"
                  >
                    {t(lang, 'faction.giftAether')}
                  </button>
                  <button
                    type="button"
                    disabled={f.hostile || f.relation < 20 || world.merchant.active || world.resources.silver < 25}
                    onClick={() => onCallAirship(fid)}
                    className="brass-btn-primary px-2.5 py-1.5 rounded text-xs flex items-center gap-1 disabled:opacity-40"
                  >
                    <Ship className="w-3.5 h-3.5" />
                    {t(lang, 'faction.callAirship')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </ModalShell>
    );
  }

  // 6. MERCHANT AIRSHIP TRADE
  if (activeModal === 'trade') {
    return (
      <ModalShell title={t(lang, 'nav.trade')}>
        {!world.merchant.active ? (
          <p className="text-sm text-[#b6ab96]">{t(lang, 'trade.none')}</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-[#d8ccb8]">
              <span>{t(lang, `faction.${world.merchant.factionId}.name`)}</span>
              <span className="font-mono-num text-[#e5c770] font-bold">
                {t(lang, 'res.silver')}: {Math.floor(world.resources.silver)}
              </span>
            </div>
            <div className="space-y-1.5">
              {world.merchant.offers.map((offer) => (
                <div key={offer.resource} className="brass-card rounded px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="w-32 font-semibold text-[#f4e7cb]">{t(lang, `res.${offer.resource}`)}</div>
                  <div className="font-mono-num text-[#a89d8a]">
                    {t(lang, 'trade.you')}: {Math.floor(world.resources[offer.resource])} · {t(lang, 'trade.ship')}: {offer.stock}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={offer.stock <= 0 || world.resources.silver < offer.buyPrice}
                      onClick={() => onTrade(offer.resource, 'buy', offer.resource === 'relics' ? 1 : 5)}
                      className="brass-btn-primary px-2.5 py-1 rounded text-[11px] disabled:opacity-40"
                    >
                      {t(lang, 'trade.buy')} ({offer.buyPrice} Ag)
                    </button>
                    <button
                      type="button"
                      disabled={world.resources[offer.resource] < 1}
                      onClick={() => onTrade(offer.resource, 'sell', offer.resource === 'relics' ? 1 : 5)}
                      className="brass-btn px-2.5 py-1 rounded text-[11px] disabled:opacity-40"
                    >
                      {t(lang, 'trade.sell')} (+{offer.sellPrice} Ag)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </ModalShell>
    );
  }

  // 7. SAVE & LOAD MODAL
  if (activeModal === 'save') {
    const slots = listSaveSlots();
    const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        if (typeof r.result === 'string') onImportJson(r.result);
      };
      r.readAsText(f);
    };

    return (
      <ModalShell title={t(lang, 'save.title')}>
        <div className="space-y-2.5">
          {slots.map(({ slotId, meta }) => (
            <div key={slotId} className="brass-card rounded p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[#f4e7cb]">
                  {slotId === 'auto' ? t(lang, 'save.slotAuto') : `${t(lang, 'save.slot')} ${slotId.replace('slot', '')}`}
                </div>
                <div className="text-xs text-[#a89d8a] font-mono-num">
                  {meta ? `${meta.colonyName} · ${t(lang, 'hud.day')} ${meta.day} (${t(lang, `season.${meta.season}`)})` : t(lang, 'save.empty')}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {slotId !== 'auto' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onSaveSlot(slotId)) setSaveFeedback(`${t(lang, 'save.savedMsg')} (${slotId})`);
                    }}
                    className="brass-btn-primary px-3 py-1.5 rounded text-xs"
                  >
                    {t(lang, 'save.saveBtn')}
                  </button>
                )}
                {meta && (
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSlot(slotId);
                      onCloseModal();
                    }}
                    className="brass-btn px-3 py-1.5 rounded text-xs"
                  >
                    {t(lang, 'save.loadBtn')}
                  </button>
                )}
              </div>
            </div>
          ))}

          {saveFeedback && <div className="text-xs text-[#6ee08d]">{saveFeedback}</div>}

          <div className="pt-3 border-t border-[#b9893d]/25 flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={onExportJson} className="brass-btn px-3 py-1.5 rounded text-xs flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5 text-[#e5b869]" />
              {t(lang, 'save.exportJson')}
            </button>
            <label className="brass-btn px-3 py-1.5 rounded text-xs flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#58e1f0]" />
              {t(lang, 'save.importJson')}
              <input type="file" accept=".json,application/json" onChange={handleImport} className="hidden" />
            </label>
          </div>
        </div>
      </ModalShell>
    );
  }

  // 8. COLONY CHRONICLE
  return (
    <ModalShell title={t(lang, 'chronicle.title')}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {[
            [t(lang, 'chronicle.days'), world.chronicle.daysSurvived],
            [t(lang, 'chronicle.raids'), world.chronicle.raidsRepelled],
            [t(lang, 'chronicle.built'), world.chronicle.structuresBuilt],
            [t(lang, 'chronicle.expeditions'), world.chronicle.expeditionsCompleted],
            [t(lang, 'chronicle.defeated'), world.chronicle.enemiesDefeated],
            [t(lang, 'chronicle.golems'), world.chronicle.golemsCrafted],
          ].map(([lbl, val]) => (
            <div key={String(lbl)} className="brass-card rounded p-3">
              <div className="text-[11px] text-[#a89d8a]">{lbl}</div>
              <div className="text-xl font-mono-num font-bold text-[#f4e7cb] mt-0.5">{val}</div>
            </div>
          ))}
        </div>

        <div className="brass-card rounded p-3.5 text-xs text-[#d8ccb8] space-y-1.5">
          <div className="font-semibold text-[#e5b869]">{t(lang, 'chronicle.victoryPaths')}</div>
          <p>
            1. <strong>{t(lang, 'struct.skyship_drydock')}</strong> — {t(lang, 'chronicle.path1')}
          </p>
          <p>
            2. <strong>{t(lang, 'struct.citadel_beacon')}</strong> — {t(lang, 'chronicle.path2', { relics: world.resources.relics })}
          </p>
        </div>
      </div>
    </ModalShell>
  );
};
