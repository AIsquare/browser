import React, { useEffect, useRef, useState } from 'react';

export interface BYOKKeyValues {
  togetherApiKey: string;
  jevApiKey: string;
}

export interface BYOKModalProps {
  isOpen: boolean;
  initialValues: BYOKKeyValues;
  onSave: (values: BYOKKeyValues) => void;
  onClear: () => void;
  onClose: () => void;
}

export const BYOKModal: React.FC<BYOKModalProps> = ({
  isOpen,
  initialValues,
  onSave,
  onClear,
  onClose,
}) => {
  const [togetherApiKey, setTogetherApiKey] = useState(initialValues.togetherApiKey);
  const [jevApiKey, setJevApiKey] = useState(initialValues.jevApiKey);
  const [showTogetherKey, setShowTogetherKey] = useState(false);
  const [showJevKey, setShowJevKey] = useState(false);

  const wasOpenRef = useRef(false);
  const togetherInputRef = useRef<HTMLInputElement>(null);

  // Sync draft state strictly when isOpen flips from false -> true
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setTogetherApiKey(initialValues.togetherApiKey);
      setJevApiKey(initialValues.jevApiKey);
      setShowTogetherKey(false);
      setShowJevKey(false);
      requestAnimationFrame(() => {
        togetherInputRef.current?.focus();
      });
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialValues]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const trimmedTogether = togetherApiKey.trim();
  const trimmedJev = jevApiKey.trim();
  const canSave = trimmedTogether.length > 0 && trimmedJev.length > 0;
  const hasAnyValue =
    togetherApiKey.length > 0 ||
    jevApiKey.length > 0 ||
    initialValues.togetherApiKey.length > 0 ||
    initialValues.jevApiKey.length > 0;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave) return;
    onSave({
      togetherApiKey: trimmedTogether,
      jevApiKey: trimmedJev,
    });
  };

  const handleClear = () => {
    setTogetherApiKey('');
    setJevApiKey('');
    onClear();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/40 backdrop-blur-[1px] font-sans antialiased"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-white border border-zinc-200 shadow-[0_20px_50px_-16px_rgba(24,24,27,0.22)] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-100 flex items-center justify-between gap-4">
          <div>
            <h2
              id="byok-modal-title"
              className="text-[15px] font-semibold tracking-tight text-zinc-950"
            >
              Connect API Keys
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Session-only credentials for live research and host Q&amp;A.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close API key modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 cursor-pointer shrink-0"
          >
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M4 4L12 12M12 4L4 12"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} autoComplete="off">
          <div className="px-6 py-5 space-y-4">
            {/* Together AI API Key */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="together-api-key"
                  className="text-xs font-medium text-zinc-900"
                >
                  Together AI API Key
                </label>
                <span className="text-[11px] text-zinc-500">Used for research synthesis</span>
              </div>
              <div className="relative">
                <input
                  ref={togetherInputRef}
                  id="together-api-key"
                  name="together_api_key"
                  type={showTogetherKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={togetherApiKey}
                  onChange={(event) => setTogetherApiKey(event.target.value)}
                  placeholder="Enter Together AI key"
                  className="w-full rounded-lg border border-zinc-200 bg-white pl-3 pr-10 py-2 text-sm font-mono text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowTogetherKey((prev) => !prev)}
                  aria-label={showTogetherKey ? 'Hide Together AI API key' : 'Show Together AI API key'}
                  className="absolute inset-y-0 right-0 px-3 inline-flex items-center text-zinc-400 hover:text-zinc-700 transition-colors focus-visible:outline-none focus-visible:text-zinc-900 cursor-pointer"
                >
                  {showTogetherKey ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>

            {/* TypeSafe Jev API Key */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="jev-api-key"
                  className="text-xs font-medium text-zinc-900"
                >
                  TypeSafe Jev API Key
                </label>
                <span className="text-[11px] text-zinc-500">Used for source curation</span>
              </div>
              <div className="relative">
                <input
                  id="jev-api-key"
                  name="jev_api_key"
                  type={showJevKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={jevApiKey}
                  onChange={(event) => setJevApiKey(event.target.value)}
                  placeholder="Enter TypeSafe Jev key"
                  className="w-full rounded-lg border border-zinc-200 bg-white pl-3 pr-10 py-2 text-sm font-mono text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowJevKey((prev) => !prev)}
                  aria-label={showJevKey ? 'Hide TypeSafe Jev API key' : 'Show TypeSafe Jev API key'}
                  className="absolute inset-y-0 right-0 px-3 inline-flex items-center text-zinc-400 hover:text-zinc-700 transition-colors focus-visible:outline-none focus-visible:text-zinc-900 cursor-pointer"
                >
                  {showJevKey ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>

            {/* Calm, Accurate 2-Line Trust Notice */}
            <div className="rounded-lg bg-zinc-50 border border-zinc-200/80 px-3.5 py-3 text-xs leading-relaxed text-zinc-600 space-y-1">
              <p>
                Keys are sent over HTTPS, encrypted in RAM, deleted right after your job finishes,
                and never stored in a database.
              </p>
              <p className="text-zinc-500">
                <span className="font-medium text-zinc-700">Tip:</span> create a dedicated key
                with a $5 spend limit.
              </p>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="px-6 py-3.5 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasAnyValue}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900 disabled:text-zinc-300 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:rounded cursor-pointer"
            >
              Clear keys
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSave}
                className="px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 disabled:bg-zinc-200 disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-2 cursor-pointer"
              >
                Save for Session
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

const EyeIcon: React.FC = () => (
  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M1.75 8C2.85 5.6 5.2 4 8 4C10.8 4 13.15 5.6 14.25 8C13.15 10.4 10.8 12 8 12C5.2 12 2.85 10.4 1.75 8Z"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="8" cy="8" r="1.75" stroke="currentColor" strokeWidth="1.35" />
  </svg>
);

const EyeOffIcon: React.FC = () => (
  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M2.25 2.25L13.75 13.75M6.7 4.2C7.12 4.07 7.55 4 8 4C10.8 4 13.15 5.6 14.25 8C13.85 8.88 13.28 9.65 12.58 10.28M9.55 9.55C9.15 9.95 8.6 10.2 8 10.2C6.78 10.2 5.8 9.22 5.8 8C5.8 7.4 6.05 6.85 6.45 6.45M4.42 5.72C3.3 6.38 2.38 7.36 1.75 8C2.85 10.4 5.2 12 8 12C9.04 12 10.02 11.78 10.9 11.38"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export default BYOKModal;
