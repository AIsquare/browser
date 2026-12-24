import React from 'react';

export type WorkspaceStep = 1 | 2 | 3;

export interface WorkspaceTopBarProps {
  activeStep: WorkspaceStep;
  isDemoMode?: boolean;
  hasConnectedKeys: boolean;
  onLogoClick: () => void;
  onOpenKeysModal: () => void;
  onStepChange?: (step: WorkspaceStep) => void;
}

const STEPS: ReadonlyArray<{ id: WorkspaceStep; label: string; shortLabel: string }> = [
  { id: 1, label: '1. Pick Sources', shortLabel: '1. Sources' },
  { id: 2, label: '2. Read Brief', shortLabel: '2. Brief' },
  { id: 3, label: '3. Listen & Ask', shortLabel: '3. Listen' },
];

export const WorkspaceTopBar: React.FC<WorkspaceTopBarProps> = ({
  activeStep,
  isDemoMode = false,
  hasConnectedKeys,
  onLogoClick,
  onOpenKeysModal,
  onStepChange,
}) => {
  return (
    <header className="w-full border-b border-zinc-200/90 bg-white/95 backdrop-blur-xs sticky top-0 z-30 font-sans antialiased">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        {/* Left: Research Deck Logo Button */}
        <button
          type="button"
          onClick={onLogoClick}
          aria-label="Return to Research Deck landing page"
          className="flex items-center gap-2.5 text-left rounded-lg py-1 pr-2 -ml-1 hover:bg-zinc-100/80 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 cursor-pointer"
        >
          <span
            className="w-6 h-6 rounded-md bg-zinc-900 text-white inline-flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <svg
              className="w-3.5 h-3.5"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect x="2" y="2.5" width="12" height="2.4" rx="0.8" fill="currentColor" />
              <rect
                x="2"
                y="6.8"
                width="9.5"
                height="2.4"
                rx="0.8"
                fill="currentColor"
                fillOpacity="0.72"
              />
              <rect
                x="2"
                y="11.1"
                width="6.5"
                height="2.4"
                rx="0.8"
                fill="currentColor"
                fillOpacity="0.45"
              />
            </svg>
          </span>
          <span className="text-sm font-semibold tracking-tight text-zinc-950">
            Research Deck
          </span>
        </button>

        {/* Center: 3-Step Progress Indicator */}
        <nav aria-label="Workspace progress" className="hidden md:flex items-center gap-1 min-w-0">
          {STEPS.map((step, index) => {
            const isActive = step.id === activeStep;
            const isCompleted = step.id < activeStep;
            const isInteractive = Boolean(onStepChange);

            const stepClasses = `px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              isActive
                ? 'bg-zinc-900 text-white font-medium'
                : isCompleted
                  ? 'text-zinc-800 hover:bg-zinc-100 font-medium'
                  : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100/80'
            } ${
              isInteractive
                ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-1'
                : 'cursor-default'
            }`;

            return (
              <React.Fragment key={step.id}>
                {isInteractive ? (
                  <button
                    type="button"
                    onClick={() => onStepChange?.(step.id)}
                    aria-current={isActive ? 'step' : undefined}
                    className={stepClasses}
                  >
                    <span>{step.label}</span>
                  </button>
                ) : (
                  <span
                    aria-current={isActive ? 'step' : undefined}
                    className={stepClasses}
                  >
                    {step.label}
                  </span>
                )}
                {index < STEPS.length - 1 && (
                  <span aria-hidden="true" className="text-zinc-300 text-xs select-none px-0.5">
                    →
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        {/* Right: Quiet Demo Badge + Key Status Pill */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isDemoMode && (
            <span className="hidden lg:inline-flex items-center px-2.5 py-1 rounded-md bg-zinc-50 border border-zinc-200/80 text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
              Sample mode <span className="mx-1 text-zinc-300" aria-hidden="true">·</span> audio
              playback is free
            </span>
          )}

          <button
            type="button"
            onClick={onOpenKeysModal}
            className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer ${
              hasConnectedKeys
                ? 'px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/90 hover:bg-emerald-100/70'
                : 'px-3 py-1.5 rounded-lg bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 hover:text-zinc-950 hover:border-zinc-300'
            }`}
          >
            {hasConnectedKeys ? (
              <>
                <svg
                  className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M3.5 8.5L6.5 11.5L12.5 4.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Keys connected</span>
              </>
            ) : (
              <>
                <svg
                  className="w-3.5 h-3.5 text-zinc-400 shrink-0"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M9.75 7.5C11.27 7.5 12.5 6.27 12.5 4.75C12.5 3.23 11.27 2 9.75 2C8.23 2 7 3.23 7 4.75C7 5.14 7.08 5.51 7.23 5.84L2.5 10.57V13.5H5.43V11.5H7.43V9.5L8.66 8.27C9 8.42 9.37 7.5 9.75 7.5Z"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Connect API Keys</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Compact Orientation Strip */}
      <div className="md:hidden border-t border-zinc-100 bg-zinc-50/70 px-4 py-2 flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1">
          {STEPS.map((step, index) => {
            const isActive = step.id === activeStep;
            const isInteractive = Boolean(onStepChange);
            return (
              <React.Fragment key={step.id}>
                {isInteractive ? (
                  <button
                    type="button"
                    onClick={() => onStepChange?.(step.id)}
                    aria-current={isActive ? 'step' : undefined}
                    className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-zinc-900 text-white font-medium'
                        : 'text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    {step.shortLabel}
                  </button>
                ) : (
                  <span
                    aria-current={isActive ? 'step' : undefined}
                    className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 ${
                      isActive ? 'bg-zinc-900 text-white font-medium' : 'text-zinc-500'
                    }`}
                  >
                    {step.shortLabel}
                  </span>
                )}
                {index < STEPS.length - 1 && (
                  <span aria-hidden="true" className="text-zinc-300 text-[11px]">
                    →
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {isDemoMode && (
          <span className="text-[11px] text-zinc-500 whitespace-nowrap shrink-0">
            Sample mode
          </span>
        )}
      </div>
    </header>
  );
};

export default WorkspaceTopBar;
