import {Lock, CheckCheck} from 'lucide-react';
import type {Character, CharacterPosition} from '../types/studio';
import {POSITION_LABELS} from '../data/storyPresets';
import {
  assignStageSlot,
  resolveEffectiveStageSlots,
  STAGE_SLOT_ORDER,
} from '../utils/stageBlocking';

interface StageSlotsControlProps {
  characters: Character[];
  stageSlots?: Record<string, CharacterPosition>;
  onChangeStageSlots: (nextSlots: Record<string, CharacterPosition>) => void;
  onApplyToAllScenes?: () => void;
  hasStoryboard?: boolean;
  compact?: boolean;
}

export function StageSlotsControl({
  characters,
  stageSlots,
  onChangeStageSlots,
  onApplyToAllScenes,
  hasStoryboard = false,
  compact = false,
}: StageSlotsControlProps) {
  if (characters.length === 0) return null;

  const resolved = resolveEffectiveStageSlots(characters, stageSlots);

  const handleSelectSlot = (charId: string, slot: CharacterPosition) => {
    const updated = assignStageSlot(resolved, characters, charId, slot);
    onChangeStageSlots(updated);
  };

  return (
    <div
      className={`rounded-2xl border border-white/[0.08] bg-[#14171C] ${
        compact ? 'p-4 space-y-3' : 'p-5 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#6366F1]/15 text-[#818CF8]">
            <Lock className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="text-[13.5px] font-semibold text-zinc-100">
              Posisi Panggung Tetap
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              Kunci slot agar karakter tidak bertukar tempat antar adegan.
            </p>
          </div>
        </div>

        {hasStoryboard && onApplyToAllScenes && (
          <button
            type="button"
            onClick={onApplyToAllScenes}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-[#6366F1]/35 bg-[#6366F1]/15 px-3 text-[12px] font-medium text-indigo-200 transition-colors hover:bg-[#6366F1]/25 cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>Terapkan Posisi Karakter ke Semua Scene</span>
          </button>
        )}
      </div>

      <div className={`grid gap-2.5 ${compact ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
        {characters.slice(0, 6).map((char) => {
          const activeSlot = resolved[char.id] || 'center';
          const initial = (char.name.trim() || '?').slice(0, 1).toUpperCase();

          return (
            <div
              key={char.id}
              className="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#0E1115] p-2.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#14171C] text-[10px] font-semibold text-zinc-300 ring-1 ring-white/[0.08]">
                  {char.avatarDataUrl ? (
                    <img
                      src={char.avatarDataUrl}
                      alt={char.name || 'Karakter'}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{initial}</span>
                  )}
                </div>
                <span className="truncate text-[12.5px] font-medium text-zinc-200">
                  {char.name || 'Karakter'}
                </span>
              </div>

              <div
                role="group"
                aria-label={`Slot panggung ${char.name || 'Karakter'}`}
                className="grid grid-cols-3 gap-1 rounded-lg bg-[#14171C] p-0.5"
              >
                {STAGE_SLOT_ORDER.map((slot) => {
                  const selected = activeSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectSlot(char.id, slot)}
                      className={`rounded-md py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#6366F1] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {POSITION_LABELS[slot]}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
