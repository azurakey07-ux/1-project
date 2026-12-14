import React, { useState } from 'react';
import { Dices, Download, FolderOpen, Play, Upload } from 'lucide-react';
import { t } from '../i18n/translations';
import { generateDefaultCrew } from '../sim/worldGen';
import { listSaveSlots, type SaveSlotMeta } from '../sim/engine';
import type { Difficulty, Language, NewGameConfig, StorytellerId } from '../types/game';

interface TitleScreenProps {
  lang: Language;
  onToggleLang: (l: Language) => void;
  onStartNewGame: (cfg: NewGameConfig) => void;
  onLoadSlot: (slotId: string) => void;
  onImportJson: (jsonText: string) => void;
  pwaInstallable: boolean;
  onPwaInstall: () => void;
}

const STORYTELLERS: StorytellerId[] = ['aurelia', 'rowan', 'vex'];
const DIFFICULTIES: Difficulty[] = ['frontier', 'standard', 'ironclad'];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  lang,
  onToggleLang,
  onStartNewGame,
  onLoadSlot,
  onImportJson,
  pwaInstallable,
  onPwaInstall,
}) => {
  const [tab, setTab] = useState<'new' | 'load'>('new');
  const [colonyName, setColonyName] = useState('Aetherstead');
  const [seed, setSeed] = useState(4219);
  const [difficulty, setDifficulty] = useState<Difficulty>('standard');
  const [storyteller, setStoryteller] = useState<StorytellerId>('aurelia');
  const [crew, setCrew] = useState(() => generateDefaultCrew(4219));
  const [importError, setImportError] = useState<string | null>(null);

  const saves: Array<{ slotId: string; meta: SaveSlotMeta | null }> = listSaveSlots();
  const existingSaves = saves.filter((s) => s.meta !== null);

  const handleRerollSeed = () => {
    const next = Math.floor(1000 + Math.random() * 89999);
    setSeed(next);
    setCrew(generateDefaultCrew(next));
  };

  const handleRerollCrew = () => {
    setCrew(generateDefaultCrew(Math.floor(Math.random() * 99999)));
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (!text) {
        setImportError('Invalid save file.');
        return;
      }
      setImportError(null);
      onImportJson(text);
    };
    reader.readAsText(file);
  };

  const handleLaunch = () => {
    onStartNewGame({
      colonyName: colonyName.trim() || 'Aetherstead',
      storyteller,
      seed,
      difficulty,
      crew,
    });
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-5 md:p-8 pointer-events-none">
      {/* Subtle left-side contrast scrim so right-hand HD-2D live world shines clearly */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(95deg, rgba(11, 14, 20, 0.92) 0%, rgba(11, 14, 20, 0.78) 40%, rgba(11, 14, 20, 0.16) 72%, rgba(11, 14, 20, 0.25) 100%)',
        }}
      />

      {/* Top row: Language Switch & PWA Install */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="pointer-events-auto flex items-center gap-3">
          {/* Custom SVG Brass & Rune Emblem + Title Lockup */}
          <svg viewBox="0 0 64 64" className="w-12 h-12 shrink-0" aria-hidden="true">
            <rect x="2" y="2" width="60" height="60" rx="12" fill="#151923" stroke="#d8a856" strokeWidth="2.5" />
            <circle cx="32" cy="32" r="18" fill="none" stroke="#c79546" strokeWidth="5" strokeDasharray="6 4" />
            <polygon points="32,14 43,32 32,50 21,32" fill="#58e1f0" stroke="#133d4a" strokeWidth="2" />
            <polygon points="32,20 38,32 32,44 26,32" fill="#c7fcff" />
          </svg>
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-bold text-[#f4e7cb] leading-none tracking-wide">
              {t(lang, 'app.title')}
            </h1>
            <p className="text-xs md:text-sm text-[#c79546] mt-1 tracking-wider">
              {t(lang, 'app.subtitle')}
            </p>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {pwaInstallable && (
            <button
              type="button"
              onClick={onPwaInstall}
              className="brass-btn px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#58e1f0]" />
              {t(lang, 'hud.installApp')}
            </button>
          )}
          <div className="flex items-center rounded border border-[#b9893d]/50 bg-[#14171e] p-0.5" role="group" aria-label="Language">
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                lang === 'en' ? 'bg-[#b47c2c] text-[#120e07]' : 'text-[#b6ab96] hover:text-[#efe6d5]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('id')}
              className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                lang === 'id' ? 'bg-[#b47c2c] text-[#120e07]' : 'text-[#b6ab96] hover:text-[#efe6d5]'
              }`}
            >
              ID
            </button>
          </div>
        </div>
      </div>

      {/* Center-Left Expedition Setup Panel */}
      <div className="relative z-10 my-auto w-full max-w-[560px] pointer-events-auto">
        <div className="brass-panel rounded-lg p-5 max-h-[74vh] overflow-y-auto">
          {/* Tab Switcher */}
          <div className="flex items-center gap-2 mb-4 border-b border-[#b9893d]/25 pb-3">
            <button
              type="button"
              onClick={() => setTab('new')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded whitespace-nowrap transition-colors ${
                tab === 'new' ? 'brass-btn-active border border-[#e5b869]' : 'text-[#b6ab96] hover:text-[#efe6d5]'
              }`}
            >
              {t(lang, 'title.newExpedition')}
            </button>
            <button
              type="button"
              onClick={() => setTab('load')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                tab === 'load' ? 'brass-btn-active border border-[#e5b869]' : 'text-[#b6ab96] hover:text-[#efe6d5]'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              {t(lang, 'title.continueSave')}
              {existingSaves.length > 0 && <span className="font-mono-num text-xs text-[#e5b869]">({existingSaves.length})</span>}
            </button>
          </div>

          {tab === 'new' ? (
            <div className="space-y-4">
              {/* Colony Name & Seed */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="colony-name-input" className="block text-xs text-[#b6ab96] mb-1">
                    {t(lang, 'title.colonyName')}
                  </label>
                  <input
                    id="colony-name-input"
                    type="text"
                    value={colonyName}
                    onChange={(e) => setColonyName(e.target.value)}
                    maxLength={28}
                    className="w-full rounded bg-[#10131a] border border-[#b9893d]/40 px-3 py-1.5 text-sm text-[#efe6d5] focus:outline-none focus:border-[#e5b869]"
                  />
                </div>
                <div>
                  <label htmlFor="map-seed-input" className="block text-xs text-[#b6ab96] mb-1">
                    {t(lang, 'title.mapSeed')}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="map-seed-input"
                      type="number"
                      value={seed}
                      onChange={(e) => setSeed(Number(e.target.value) || 1)}
                      className="w-full rounded bg-[#10131a] border border-[#b9893d]/40 px-3 py-1.5 text-sm font-mono-num text-[#efe6d5] focus:outline-none focus:border-[#e5b869]"
                    />
                    <button
                      type="button"
                      onClick={handleRerollSeed}
                      aria-label={t(lang, 'title.rerollSeed')}
                      className="brass-btn px-2.5 py-1.5 rounded text-xs shrink-0"
                    >
                      <Dices className="w-4 h-4 text-[#e5b869]" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Difficulty */}
              <div>
                <span className="block text-xs text-[#b6ab96] mb-1.5">{t(lang, 'title.difficulty')}</span>
                <div className="grid grid-cols-3 gap-2">
                  {DIFFICULTIES.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDifficulty(d)}
                      className={`px-2 py-1.5 text-xs rounded border transition-colors whitespace-nowrap truncate ${
                        difficulty === d
                          ? 'brass-btn-active border-[#e5b869]'
                          : 'bg-[#131720] border-[#b9893d]/25 text-[#b6ab96] hover:border-[#b9893d]/60'
                      }`}
                    >
                      {t(lang, `title.diff.${d}`)}
                    </button>
                  ))}
                </div>
              </div>

              {/* AI Storyteller */}
              <div>
                <span className="block text-xs text-[#b6ab96] mb-1.5">{t(lang, 'title.storyteller')}</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {STORYTELLERS.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStoryteller(st)}
                      className={`text-left p-2.5 rounded border transition-colors ${
                        storyteller === st
                          ? 'brass-btn-active border-[#e5b869]'
                          : 'bg-[#131720] border-[#b9893d]/25 text-[#c7bca8] hover:border-[#b9893d]/60'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#f4e7cb]">
                        {t(lang, `storyteller.${st}.name`)}
                      </div>
                      <p className="text-[11px] text-[#a89d8a] mt-0.5 leading-snug">
                        {t(lang, `storyteller.${st}.desc`)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Starting 4-Colonist Crew */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs text-[#b6ab96]">{t(lang, 'title.crew')}</span>
                  <button
                    type="button"
                    onClick={handleRerollCrew}
                    className="text-xs text-[#e5b869] hover:text-[#f7d894] flex items-center gap-1"
                  >
                    <Dices className="w-3.5 h-3.5" />
                    {t(lang, 'title.rerollCrew')}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {crew.map((member, i) => (
                    <div key={i} className="brass-card rounded px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#f4e7cb] truncate">{member.name}</span>
                        <span className="text-[11px] text-[#58e1f0] shrink-0">{t(lang, `role.${member.role}`)}</span>
                      </div>
                      <div className="text-[11px] text-[#a89d8a] mt-0.5 truncate">
                        {member.traits.map((tr) => t(lang, `trait.${tr}`)).join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Primary CTA */}
              <div className="pt-1">
                <button
                  type="button"
                  data-start="true"
                  onClick={handleLaunch}
                  className="brass-btn-primary w-full py-2.5 px-5 rounded text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {t(lang, 'title.launch')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {existingSaves.length === 0 ? (
                <p className="text-sm text-[#a89d8a] py-6 text-center">{t(lang, 'title.noSaves')}</p>
              ) : (
                <div className="space-y-2">
                  {existingSaves.map(({ slotId, meta }) => (
                    <div key={slotId} className="brass-card rounded p-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[#f4e7cb]">{meta!.colonyName}</div>
                        <div className="text-xs text-[#a89d8a] font-mono-num">
                          {slotId === 'auto' ? t(lang, 'save.slotAuto') : `${t(lang, 'save.slot')} ${slotId.replace('slot', '')}`}
                          {' · '}
                          {t(lang, 'hud.day')} {meta!.day} ({t(lang, `season.${meta!.season}`)})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLoadSlot(slotId)}
                        className="brass-btn-primary px-3.5 py-1.5 rounded text-xs whitespace-nowrap"
                      >
                        {t(lang, 'save.loadBtn')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-[#b9893d]/25 flex items-center justify-between gap-3">
                <label className="brass-btn px-3 py-1.5 rounded text-xs cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-[#e5b869]" />
                  {t(lang, 'title.importJson')}
                  <input type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" />
                </label>
                {importError && <span className="text-xs text-[#f07171]">{importError}</span>}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom single-line control hint */}
      <div className="relative z-10 text-xs text-[#c7bca8]/85 tracking-wide">
        {t(lang, 'title.controlsHint')}
      </div>
    </div>
  );
};
