import { useEffect, useState } from 'react';

export interface ByokCredentials {
  togetherApiKey: string;
  jevApiKey: string;
}

interface BYOKModalProps {
  isOpen: boolean;
  initialValues: ByokCredentials;
  onSave: (credentials: ByokCredentials) => void;
  onClear: () => void;
  onClose: () => void;
}

export function BYOKModal({
  isOpen,
  initialValues,
  onSave,
  onClear,
  onClose,
}: BYOKModalProps) {
  const [togetherApiKey, setTogetherApiKey] = useState(initialValues.togetherApiKey);
  const [jevApiKey, setJevApiKey] = useState(initialValues.jevApiKey);

  useEffect(() => {
    if (!isOpen) return;
    setTogetherApiKey(initialValues.togetherApiKey);
    setJevApiKey(initialValues.jevApiKey);
  }, [isOpen, initialValues.togetherApiKey, initialValues.jevApiKey]);

  if (!isOpen) return null;

  const canSave = togetherApiKey.trim().length > 0 && jevApiKey.trim().length > 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
      <div
        className="w-full max-w-md rounded-2xl border border-neutral-800 bg-neutral-950 p-6 text-neutral-100"
        role="dialog"
        aria-modal="true"
        aria-labelledby="byok-title"
      >
        <h2 id="byok-title" className="text-lg font-medium text-white">
          Connect Your API Keys
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">
          Used only to run the research pipeline you request. Keys are kept in
          browser memory for this session and discarded on the server when your
          job finishes.
        </p>

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="together-api-key" className="block text-xs font-medium text-neutral-300">
              Together AI API Key (Synthesis &amp; Selection)
            </label>
            <input
              id="together-api-key"
              type="password"
              autoComplete="off"
              value={togetherApiKey}
              onChange={(event) => setTogetherApiKey(event.target.value)}
              placeholder="tgp_v1_..."
              className="mt-1.5 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-white outline-none focus:border-neutral-400"
            />
          </div>

          <div>
            <label htmlFor="jev-api-key" className="block text-xs font-medium text-neutral-300">
              TypeSafe Jev API Key (Source Curation)
            </label>
            <input
              id="jev-api-key"
              type="password"
              autoComplete="off"
              value={jevApiKey}
              onChange={(event) => setJevApiKey(event.target.value)}
              placeholder="ts_..."
              className="mt-1.5 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-white outline-none focus:border-neutral-400"
            />
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setTogetherApiKey('');
              setJevApiKey('');
              onClear();
            }}
            className="text-xs text-neutral-400 hover:text-white"
          >
            Clear keys
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-neutral-700 px-3.5 py-1.5 text-sm text-neutral-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => {
                onSave({
                  togetherApiKey: togetherApiKey.trim(),
                  jevApiKey: jevApiKey.trim(),
                });
                onClose();
              }}
              className="rounded-lg bg-white px-4 py-1.5 text-sm font-medium text-neutral-950 disabled:opacity-40"
            >
              Save for Session
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
