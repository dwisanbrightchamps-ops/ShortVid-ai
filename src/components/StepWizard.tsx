import {Users, BookOpen, SlidersHorizontal, Film} from 'lucide-react';
import type {StudioStep} from '../types/studio';

interface StepWizardProps {
  currentStep: StudioStep;
  onSelectStep: (step: StudioStep) => void;
  characterCount: number;
  sceneCount?: number;
}

const STEPS: Array<{
  step: StudioStep;
  title: string;
  subtitle: string;
  icon: typeof Users;
}> = [
  {
    step: 1,
    title: '1. Cast & Voices',
    subtitle: 'Gudang Karakter',
    icon: Users,
  },
  {
    step: 2,
    title: '2. Story & World',
    subtitle: 'Konsep & Storyboard',
    icon: BookOpen,
  },
  {
    step: 3,
    title: "3. Director's Timeline",
    subtitle: 'Editor & Live Preview',
    icon: SlidersHorizontal,
  },
  {
    step: 4,
    title: '4. Studio Export',
    subtitle: 'Render Video',
    icon: Film,
  },
];

export function StepWizard({
  currentStep,
  onSelectStep,
  characterCount,
  sceneCount = 0,
}: StepWizardProps) {
  return (
    <nav
      aria-label="Tahapan produksi video"
      className="border-b border-zinc-800/80 bg-zinc-950"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <ol className="flex overflow-x-auto no-scrollbar -mb-px">
          {STEPS.map(({step, title, subtitle, icon: Icon}) => {
            const isActive = step === currentStep;
            const metaText =
              step === 1
                ? `${subtitle} · ${characterCount} cast`
                : step === 2 && sceneCount > 0
                  ? `${subtitle} · ${sceneCount} adegan`
                  : subtitle;
            return (
              <li key={step} className="flex-1 min-w-[190px]">
                <button
                  type="button"
                  onClick={() => onSelectStep(step)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`group relative flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500 cursor-pointer ${
                    isActive
                      ? 'text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/40'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors ${
                      isActive
                        ? 'bg-violet-600/20 text-violet-300 ring-1 ring-inset ring-violet-500/40'
                        : 'bg-zinc-900 text-zinc-500 group-hover:text-zinc-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold leading-tight whitespace-nowrap truncate">
                      {title}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-zinc-500 whitespace-nowrap truncate tabular-nums">
                      {metaText}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 bottom-0 h-[2px] transition-opacity duration-150 ${
                      isActive
                        ? 'bg-gradient-to-r from-violet-500 to-cyan-400 opacity-100'
                        : 'bg-zinc-700 opacity-0 group-hover:opacity-40'
                    }`}
                  />
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
