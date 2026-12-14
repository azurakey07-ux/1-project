import React, { useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Flame,
  Mail,
  MapPin,
  Shield,
  Square,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations';
import { STRUCTURE_DEFS } from '../sim/catalog';
import { tileIndex } from '../sim/pathfinding';
import type {
  Colonist,
  EventLetter,
  Language,
  LetterKind,
  WorldState,
} from '../types/game';

interface InspectorAndAlertsProps {
  world: WorldState;
  lang: Language;
  selectedColonistIds: string[];
  selectedTile: { x: number; y: number } | null;
  onToggleDraft: (ids: string[]) => void;
  onIgniteEndgame: (kind: 'skyship' | 'beacon') => void;
  onJumpTo: (x: number, y: number) => void;
  onAcceptWanderer: (letterId: string) => void;
  onOpenTrade: () => void;
  onOpenMap: () => void;
  onMarkLetterRead: (letterId: string) => void;
}

const LETTER_STYLES: Record<LetterKind, string> = {
  info: 'border-[#7c94b8]/60 bg-[#151b26]/95 text-[#dce8fa]',
  trade: 'border-[#e5b869]/75 bg-[#241d11]/95 text-[#ffefc9]',
  opportunity: 'border-[#58e1f0]/75 bg-[#10232b]/95 text-[#d9fbff]',
  threat: 'border-[#e87a4a]/80 bg-[#291712]/95 text-[#ffe1d4]',
  critical: 'border-[#eb5252]/90 bg-[#2e1215]/95 text-[#ffd9dc]',
};

function NeedBar({ label, value, color }: { label: string; value: number; color: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="w-20 text-[#b6ab96] truncate shrink-0">{label}</span>
      <div className="flex-1 h-1.5 bg-[#0d1016] rounded-xs overflow-hidden">
        <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <span className="w-7 text-right font-mono-num text-[#efe6d5]">{pct}</span>
    </div>
  );
}

export const InspectorAndAlerts: React.FC<InspectorAndAlertsProps> = ({
  world,
  lang,
  selectedColonistIds,
  selectedTile,
  onToggleDraft,
  onIgniteEndgame,
  onJumpTo,
  onAcceptWanderer,
  onOpenTrade,
  onOpenMap,
  onMarkLetterRead,
}) => {
  const [checklistOpen, setChecklistOpen] = useState(true);
  const [activeLetterId, setActiveLetterId] = useState<string | null>(null);

  const selectedCols: Colonist[] = world.colonists.filter(
    (c) => selectedColonistIds.includes(c.id) && c.alive
  );
  const primaryCol = selectedCols[0] ?? null;

  const inspectedTile =
    !primaryCol && selectedTile
      ? world.tiles[tileIndex(selectedTile.x, selectedTile.y, world.width)] ?? null
      : null;
  const inspectedStruct =
    inspectedTile && inspectedTile.structureId ? world.structures[inspectedTile.structureId] ?? null : null;

  const activeLetter: EventLetter | null = activeLetterId
    ? world.letters.find((l) => l.id === activeLetterId) ?? null
    : null;

  const objItems = [
    { key: 'obj.1', done: world.objectives.pipeConnected },
    { key: 'obj.2', done: world.objectives.roomAndBedBuilt },
    { key: 'obj.3', done: world.objectives.workAdjusted },
    { key: 'obj.4', done: world.objectives.researchStarted },
    { key: 'obj.5', done: world.objectives.expeditionLaunched },
  ];
  const completedCount = objItems.filter((o) => o.done).length;

  return (
    <>
      {/* Top-Left Collapsible Expedition Checklist */}
      <div className="fixed top-16 left-2.5 z-10 w-64 pointer-events-auto">
        <div className="brass-panel rounded overflow-hidden">
          <button
            type="button"
            onClick={() => setChecklistOpen((v) => !v)}
            className="w-full px-2.5 py-1.5 flex items-center justify-between text-xs font-semibold text-[#f4e7cb] hover:bg-[#1e2330]"
          >
            <span className="flex items-center gap-1.5">
              {checklistOpen ? <ChevronDown className="w-3.5 h-3.5 text-[#e5b869]" /> : <ChevronRight className="w-3.5 h-3.5 text-[#e5b869]" />}
              {t(lang, 'obj.title')}
            </span>
            <span className="font-mono-num text-[11px] text-[#e5b869]">{completedCount}/5</span>
          </button>
          {checklistOpen && (
            <ul className="px-2.5 pb-2 pt-1 space-y-1 border-t border-[#b9893d]/20 text-[11px]">
              {objItems.map((item) => (
                <li
                  key={item.key}
                  className={`flex items-start gap-1.5 leading-snug ${item.done ? 'text-[#7ab882] line-through opacity-75' : 'text-[#d8ccb8]'}`}
                >
                  {item.done ? (
                    <CheckSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#5be37d]" />
                  ) : (
                    <Square className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#b9893d]" />
                  )}
                  <span>{t(lang, item.key)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom-Left Contextual Inspector Card */}
      {(primaryCol || inspectedTile) && (
        <div className="fixed bottom-16 left-2.5 z-10 w-72 pointer-events-auto">
          <div className="brass-panel rounded p-3 space-y-2.5">
            {primaryCol ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#f4e7cb] leading-tight">
                      {primaryCol.name}
                    </div>
                    <div className="text-[11px] text-[#58e1f0]">
                      {t(lang, `role.${primaryCol.role}`)}
                      {primaryCol.traits.length > 0 && (
                        <span className="text-[#a89d8a]">
                          {' · '}
                          {primaryCol.traits.map((tr) => t(lang, `trait.${tr}`)).join(', ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleDraft(selectedCols.map((c) => c.id))}
                    className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 whitespace-nowrap ${
                      primaryCol.drafted ? 'aether-btn-active border border-[#58e1f0]' : 'brass-btn'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    {primaryCol.drafted ? t(lang, 'inspect.undraft') : t(lang, 'inspect.draft')}
                  </button>
                </div>

                {primaryCol.drafted && (
                  <p className="text-[11px] text-[#9decf7] leading-snug">
                    {t(lang, 'inspect.draftTip')}
                  </p>
                )}

                {primaryCol.mentalBreak !== 'none' && (
                  <div className="text-xs font-semibold text-[#ff8282]">
                    {t(lang, `break.${primaryCol.mentalBreak}`)}
                  </div>
                )}

                <div className="space-y-1">
                  <NeedBar label={t(lang, 'inspect.health')} value={(primaryCol.hp / primaryCol.maxHp) * 100} color="#5be37d" />
                  {primaryCol.isGolem ? (
                    <NeedBar label={t(lang, 'inspect.charge')} value={primaryCol.aetherCharge} color="#58e1f0" />
                  ) : (
                    <>
                      <NeedBar label={t(lang, 'inspect.hunger')} value={primaryCol.hunger} color="#d9a44e" />
                      <NeedBar label={t(lang, 'inspect.rest')} value={primaryCol.rest} color="#7fa8e8" />
                      <NeedBar label={t(lang, 'inspect.warmth')} value={primaryCol.warmth} color="#eb8846" />
                      <NeedBar
                        label={t(lang, 'inspect.mood')}
                        value={primaryCol.mood}
                        color={primaryCol.mood < 25 ? '#eb5959' : '#e5b869'}
                      />
                    </>
                  )}
                </div>

                <div className="pt-1.5 border-t border-[#b9893d]/20 text-[11px] text-[#c7bca8] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 truncate">
                    <Shield className="w-3 h-3 text-[#e5b869] shrink-0" />
                    {t(lang, `weapon.${primaryCol.weaponId}`)}
                  </span>
                  <span className="truncate text-[#9e9483]">{t(lang, `armor.${primaryCol.armorId}`)}</span>
                </div>

                {primaryCol.thoughts.length > 0 && (
                  <div className="pt-1 border-t border-[#b9893d]/20 space-y-0.5 max-h-20 overflow-y-auto">
                    {primaryCol.thoughts.slice(0, 4).map((th) => (
                      <div key={th.id} className="flex items-center justify-between text-[11px]">
                        <span className="text-[#b6ab96] truncate">{t(lang, `thought.${th.id}`)}</span>
                        <span className={`font-mono-num ${th.value >= 0 ? 'text-[#73db8d]' : 'text-[#f07575]'}`}>
                          {th.value >= 0 ? `+${th.value}` : th.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : inspectedTile ? (
              <>
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-[#f4e7cb]">
                    {inspectedStruct
                      ? t(lang, `struct.${inspectedStruct.type}`)
                      : `Tile (${inspectedTile.x}, ${inspectedTile.y})`}
                  </div>
                  <span className="text-[11px] font-mono-num text-[#e5b869]">
                    {Math.round(inspectedTile.tempC)}°C
                  </span>
                </div>

                <div className="text-[11px] text-[#b6ab96]">
                  {inspectedTile.roomId > 0 ? t(lang, 'hud.indoors') : t(lang, 'hud.outdoors')}
                  {' · '}
                  {inspectedTile.terrain.replace('_', ' ')}
                </div>

                {inspectedStruct && (
                  <div className="space-y-1.5 pt-1 border-t border-[#b9893d]/20">
                    <NeedBar
                      label={t(lang, 'inspect.health')}
                      value={(inspectedStruct.hp / inspectedStruct.maxHp) * 100}
                      color="#5be37d"
                    />
                    {inspectedStruct.maxFuel > 0 && (
                      <NeedBar
                        label={t(lang, 'hud.fuel')}
                        value={(inspectedStruct.fuel / inspectedStruct.maxFuel) * 100}
                        color="#f09b43"
                      />
                    )}
                    {!inspectedStruct.built ? (
                      <div className="text-xs text-[#58e1f0]">
                        {t(lang, 'inspect.building')} ({Math.round((inspectedStruct.buildProgress / inspectedStruct.buildWork) * 100)}%)
                      </div>
                    ) : (
                      (STRUCTURE_DEFS[inspectedStruct.type].conductsGrid || inspectedStruct.maxFuel > 0) && (
                        <div className={`text-xs flex items-center gap-1 ${inspectedStruct.powered ? 'text-[#6ee08d]' : 'text-[#f07878]'}`}>
                          <Flame className="w-3.5 h-3.5" />
                          {inspectedStruct.powered ? t(lang, 'inspect.powered') : t(lang, 'inspect.unpowered')}
                        </div>
                      )
                    )}

                    {/* Endgame Megaproject Ignition Buttons */}
                    {inspectedStruct.built &&
                      inspectedStruct.powered &&
                      world.endgameState === 'none' &&
                      inspectedStruct.type === 'skyship_drydock' && (
                        <button
                          type="button"
                          onClick={() => onIgniteEndgame('skyship')}
                          className="brass-btn-primary w-full py-1.5 px-2.5 rounded text-xs mt-1"
                        >
                          {t(lang, 'inspect.igniteSkyship')}
                        </button>
                      )}
                    {inspectedStruct.built &&
                      inspectedStruct.powered &&
                      world.endgameState === 'none' &&
                      inspectedStruct.type === 'citadel_beacon' && (
                        <button
                          type="button"
                          onClick={() => onIgniteEndgame('beacon')}
                          className="brass-btn-primary w-full py-1.5 px-2.5 rounded text-xs mt-1"
                        >
                          {t(lang, 'inspect.igniteBeacon')}
                        </button>
                      )}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Right-Hand Event Letter Stack */}
      <div className="fixed top-16 right-2.5 z-10 flex flex-col gap-1.5 w-60 pointer-events-auto max-h-[60vh] overflow-y-auto">
        {world.letters.slice(0, 7).map((letter) => (
          <button
            key={letter.id}
            type="button"
            onClick={() => {
              onMarkLetterRead(letter.id);
              setActiveLetterId(letter.id);
            }}
            className={`px-2.5 py-1.5 rounded border text-left transition-colors ${LETTER_STYLES[letter.kind]} ${
              letter.read ? 'opacity-78' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold min-w-0 flex-1">
                <Mail className="w-3 h-3 shrink-0" />
                <span className="truncate">{t(lang, letter.titleKey, letter.params)}</span>
              </span>
              <span className="text-[10px] font-mono-num opacity-75 shrink-0">D{letter.day}</span>
            </div>
          </button>
        ))}
      </div>

      {/* Opened Event Letter Dialog */}
      {activeLetter && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveLetterId(null);
          }}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 pointer-events-auto"
        >
          <div className="brass-panel rounded-lg w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#f4e7cb]">
                  {t(lang, activeLetter.titleKey, activeLetter.params)}
                </h2>
                <div className="text-xs text-[#a89d8a] font-mono-num">
                  {t(lang, 'hud.day')} {activeLetter.day}
                </div>
              </div>
              <button
                type="button"
                aria-label={t(lang, 'letter.dismiss')}
                onClick={() => setActiveLetterId(null)}
                className="brass-btn p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-[#e0d5c1] leading-relaxed">
              {t(lang, activeLetter.bodyKey, activeLetter.params)}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#b9893d]/25">
              {activeLetter.jumpTo && (
                <button
                  type="button"
                  onClick={() => {
                    onJumpTo(activeLetter.jumpTo!.x, activeLetter.jumpTo!.y);
                    setActiveLetterId(null);
                  }}
                  className="brass-btn px-3 py-1.5 rounded text-xs flex items-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#58e1f0]" />
                  {t(lang, 'letter.jump')}
                </button>
              )}

              {activeLetter.actionType === 'accept_wanderer' && !activeLetter.actionResolved && (
                <button
                  type="button"
                  onClick={() => {
                    onAcceptWanderer(activeLetter.id);
                    setActiveLetterId(null);
                  }}
                  className="brass-btn-primary px-3 py-1.5 rounded text-xs"
                >
                  {t(lang, 'letter.acceptWanderer')}
                </button>
              )}

              {activeLetter.actionType === 'open_trade' && world.merchant.active && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenTrade();
                    setActiveLetterId(null);
                  }}
                  className="brass-btn-primary px-3 py-1.5 rounded text-xs"
                >
                  {t(lang, 'letter.openTrade')}
                </button>
              )}

              {activeLetter.actionType === 'open_map' && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenMap();
                    setActiveLetterId(null);
                  }}
                  className="brass-btn-primary px-3 py-1.5 rounded text-xs"
                >
                  {t(lang, 'letter.openMap')}
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveLetterId(null)}
                className="brass-btn px-3 py-1.5 rounded text-xs"
              >
                {t(lang, 'letter.dismiss')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
