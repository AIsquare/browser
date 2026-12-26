import { useEffect, useMemo, useState } from 'react';
import type { CaptureSession, InventoryTab, SourceType } from '../types';
import { scanOpenTabs } from '../services/tabInventoryService';
import {
  countCollapsedDuplicates,
  groupExactDuplicates,
  type DuplicateTabGroup,
} from '../services/dedupService';
import {
  loadCaptureSession,
  saveCaptureSession,
} from '../services/storageService';
import { getTabUrlPreview } from '../services/tabUrlPresentation';
import { triageSelectedTabs } from '../services/triageService';
import {
  toggleTabSelection,
  triageDefaultSelection,
} from '../services/triageSelectionService';
import OrganizedClustersView from './OrganizedClustersView';

const SOURCE_TYPES: SourceType[] = [
  'youtube',
  'github_repo',
  'paper',
  'web_article',
  'app_utility',
];

const SOURCE_LABELS: Record<SourceType, string> = {
  youtube: 'YouTube',
  github_repo: 'GitHub',
  paper: 'Papers',
  web_article: 'Articles',
  app_utility: 'Apps',
};

function makeSession(tabs: InventoryTab[]): CaptureSession {
  const capturedAt = new Date().toISOString();
  return {
    captureSessionId: crypto.randomUUID(),
    capturedAt,
    tabs,
    selectedTabIds: groupExactDuplicates(tabs)
      .map((group) => group.canonicalTab)
      .filter((tab) => tab.sourceType !== 'app_utility')
      .map((tab) => tab.tabId),
  };
}

export default function CaptureView() {
  const [session, setSession] = useState<CaptureSession | null>(null);
  const [activeFilter, setActiveFilter] = useState<SourceType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [expandedDuplicateKeys, setExpandedDuplicateKeys] = useState<
    Set<string>
  >(() => new Set());
  const [isScanning, setIsScanning] = useState(false);
  const [isTriaging, setIsTriaging] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);
  const [error, setError] = useState('');
  const [triageError, setTriageError] = useState('');
  const [viewMode, setViewMode] = useState<'inventory' | 'organized'>(
    'inventory',
  );

  useEffect(() => {
    loadCaptureSession()
      .then((savedSession) => {
        setSession(savedSession);
        if (savedSession?.triageResult) setViewMode('organized');
      })
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error
            ? `Could not restore saved tabs: ${reason.message}`
            : 'Could not restore saved tabs.',
        );
      })
      .finally(() => setIsRestoring(false));
  }, []);

  const tabs = session?.tabs ?? [];
  const selectedIds = new Set(session?.selectedTabIds ?? []);
  const tabGroups = useMemo(() => groupExactDuplicates(tabs), [tabs]);
  const duplicateCount = countCollapsedDuplicates(tabGroups);
  const visibleGroups = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return tabGroups.filter((group) => {
      const groupTabs = [group.canonicalTab, ...group.duplicateTabs];
      const matchesType =
        activeFilter === 'all' ||
        group.canonicalTab.sourceType === activeFilter;
      const matchesSearch =
        normalizedSearch === '' ||
        groupTabs.some((tab) =>
          `${tab.title} ${tab.url}`.toLowerCase().includes(normalizedSearch),
        );
      return matchesType && matchesSearch;
    });
  }, [activeFilter, search, tabGroups]);

  const windowCount = new Set(tabs.map((tab) => tab.windowId)).size;
  const typeCounts = Object.fromEntries(
    SOURCE_TYPES.map((type) => [
      type,
      tabGroups.filter((group) => group.canonicalTab.sourceType === type)
        .length,
    ]),
  ) as Record<SourceType, number>;
  const selectedTabs = tabs.filter((tab) => selectedIds.has(tab.tabId));
  const selectedOriginCount = new Set(
    selectedTabs.map((tab) => tab.origin),
  ).size;
  const regularGroups = visibleGroups.filter(
    (group) => group.canonicalTab.sourceType !== 'app_utility',
  );
  const utilityGroups = visibleGroups.filter(
    (group) => group.canonicalTab.sourceType === 'app_utility',
  );

  async function scanTabs() {
    setIsScanning(true);
    setError('');
    try {
      const nextSession = makeSession(await scanOpenTabs());
      await saveCaptureSession(nextSession);
      setSession(nextSession);
      setViewMode('inventory');
      setTriageError('');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? `Could not scan open tabs: ${reason.message}`
          : 'Could not scan open tabs.',
      );
    } finally {
      setIsScanning(false);
    }
  }

  async function toggleTab(tabId: number) {
    if (!session) return;
    const selectedTabIds = toggleTabSelection(session.selectedTabIds, tabId);
    const nextSession = { ...session, selectedTabIds };
    setSession(nextSession);
    try {
      await saveCaptureSession(nextSession);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? `Could not save your selection: ${reason.message}`
          : 'Could not save your selection.',
      );
    }
  }

  async function organizeSelectedTabs() {
    if (!session || selectedTabs.length === 0) return;
    setIsTriaging(true);
    setTriageError('');
    try {
      const triageResult = await triageSelectedTabs(selectedTabs);
      const localExactGroups = groupExactDuplicates(session.tabs)
        .filter((group) => group.duplicateTabs.length > 0)
        .map((group) => ({
          group_id: `exact-local-${group.canonicalTab.tabId}`,
          kind: 'exact' as const,
          canonical_tab_id: group.canonicalTab.tabId,
          tab_ids: [
            group.canonicalTab.tabId,
            ...group.duplicateTabs.map((tab) => tab.tabId),
          ],
          reason: 'Identical normalized URL.',
        }));
      const organizedResult = {
        ...triageResult,
        duplicate_groups: [
          ...localExactGroups,
          ...triageResult.duplicate_groups.filter(
            (group) => group.kind === 'semantic',
          ),
        ],
        stats: {
          ...triageResult.stats,
          exact_duplicate_group_count: localExactGroups.length,
        },
      };
      const nextSession = {
        ...session,
        selectedClusterId: undefined,
        selectedTabIds: triageDefaultSelection(
          session.selectedTabIds,
          organizedResult.tab_intents,
          organizedResult.duplicate_groups,
        ),
        triageResult: organizedResult,
      };
      setSession(nextSession);
      setViewMode('organized');
      await saveCaptureSession(nextSession);
    } catch (reason) {
      setTriageError(
        reason instanceof Error
          ? `Could not organize selected tabs: ${reason.message}. Your local tab inventory is unchanged.`
          : 'Could not organize selected tabs. Your local tab inventory is unchanged.',
      );
    } finally {
      setIsTriaging(false);
    }
  }

  async function chooseCollection(
    cluster: import('../types').TriageCluster,
    selectedTabIds: number[],
  ) {
    if (!session) return;
    const nextSession = {
      ...session,
      selectedClusterId: cluster.cluster_id,
      selectedTabIds,
    };
    setSession(nextSession);
    try {
      await saveCaptureSession(nextSession);
    } catch (reason) {
      setTriageError(
        reason instanceof Error
          ? `Could not save topic collection selection: ${reason.message}`
          : 'Could not save topic collection selection.',
      );
    }
  }

  function toggleDuplicateDetails(normalizedUrl: string) {
    setExpandedDuplicateKeys((expanded) => {
      const next = new Set(expanded);
      if (next.has(normalizedUrl)) next.delete(normalizedUrl);
      else next.add(normalizedUrl);
      return next;
    });
  }

  async function closeDuplicates(group: DuplicateTabGroup) {
    if (!session) return;
    const duplicateIds = group.duplicateTabs.map((tab) => tab.tabId);
    setError('');
    try {
      await chrome.tabs.remove(duplicateIds);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? `Could not close duplicate tabs: ${reason.message}`
          : 'Could not close duplicate tabs.',
      );
      return;
    }

    const duplicateIdSet = new Set(duplicateIds);
    const nextSession = {
      ...session,
      tabs: session.tabs.filter((tab) => !duplicateIdSet.has(tab.tabId)),
      selectedTabIds: session.selectedTabIds.filter(
        (tabId) => !duplicateIdSet.has(tabId),
      ),
    };
    setSession(nextSession);
    toggleDuplicateDetails(group.normalizedUrl);
    try {
      await saveCaptureSession(nextSession);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? `Duplicate tabs were closed, but the updated inventory could not be saved: ${reason.message}`
          : 'Duplicate tabs were closed, but the updated inventory could not be saved.',
      );
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-[#f6f7f9] text-[#202a35]">
      <header className="border-b border-[#e5e9ef] bg-white px-5 pb-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#657484]">
              Research Deck
            </p>
            <h1 className="m-0 text-[21px] font-semibold tracking-[-0.03em]">
              Capture sources
            </h1>
          </div>
          <span className="rounded-full bg-[#edf3ff] px-2.5 py-1 text-[11px] font-semibold text-[#3d69b2]">
            Tab inventory
          </span>
        </div>
        <p className="mb-0 mt-2 text-[13px] leading-5 text-[#687786]">
          Inventory stays local until you organize. That action sends selected
          tab titles and URLs through your configured Research Deck gateway for
          metadata-only AI triage; page contents are not sent.
        </p>
      </header>

      <section className="px-5 pb-3 pt-4">
        <button
          type="button"
          onClick={scanTabs}
          disabled={isScanning}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#315eaa] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#274f94] disabled:opacity-70"
        >
          <span aria-hidden="true">{isScanning ? '…' : '↻'}</span>
          {isScanning ? 'Scanning tabs…' : 'Scan Open Tabs'}
        </button>
        {error && (
          <p role="alert" className="mb-0 mt-2 text-xs leading-5 text-[#b42318]">
            {error}
          </p>
        )}
      </section>

      {session && (
        <>
          {session.triageResult && (
            <nav aria-label="Capture views" className="flex gap-2 px-5 pt-3">
              <button
                type="button"
                aria-pressed={viewMode === 'inventory'}
                onClick={() => setViewMode('inventory')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                  viewMode === 'inventory'
                    ? 'bg-[#263c5c] text-white'
                    : 'bg-white text-[#637181] ring-1 ring-[#e0e5eb]'
                }`}
              >
                Tabs
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'organized'}
                onClick={() => setViewMode('organized')}
                className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                  viewMode === 'organized'
                    ? 'bg-[#263c5c] text-white'
                    : 'bg-white text-[#637181] ring-1 ring-[#e0e5eb]'
                }`}
              >
                Clusters
              </button>
            </nav>
          )}
          <section aria-label="Inventory counts" className="px-5 pb-3">
            <div className="mb-3 flex items-center justify-between text-xs text-[#687786]">
              <span>
                {tabs.length} {tabs.length === 1 ? 'tab' : 'tabs'} · {windowCount}{' '}
                {windowCount === 1 ? 'window' : 'windows'}
              </span>
              <span>{new Date(session.capturedAt).toLocaleTimeString()}</span>
            </div>
            {viewMode === 'inventory' && (
              <div className="flex flex-wrap gap-2">
                {(['all', ...SOURCE_TYPES] as const).map((filter) => {
                  const count =
                    filter === 'all' ? tabs.length : typeCounts[filter];
                  return (
                    <button
                      key={filter}
                      type="button"
                      aria-pressed={activeFilter === filter}
                      onClick={() => setActiveFilter(filter)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        activeFilter === filter
                          ? 'bg-[#263c5c] text-white'
                          : 'bg-white text-[#637181] ring-1 ring-inset ring-[#e0e5eb] hover:bg-[#f1f4f8]'
                      }`}
                    >
                      {filter === 'all' ? 'All' : SOURCE_LABELS[filter]} {count}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="px-5 pb-3">
            <label className="block">
              <span className="sr-only">Search open tabs</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search title or URL"
                className="w-full rounded-lg border border-[#dfe5ec] bg-white px-3 py-2.5 text-sm outline-none placeholder:text-[#97a2ae] focus:border-[#7899cf] focus:ring-2 focus:ring-[#dce7f8]"
              />
            </label>
          </section>

          <section
            aria-label={viewMode === 'organized' ? 'Topic clusters' : 'Open tabs'}
            className="scrollbar-hidden flex-1 overflow-y-auto px-5 pb-4"
          >
            {triageError && (
              <p
                role="alert"
                className="mb-3 rounded-lg border border-[#f1c5c1] bg-[#fff1f0] px-3 py-2 text-xs leading-5 text-[#a23730]"
              >
                {triageError}
              </p>
            )}
            {viewMode === 'organized' && session.triageResult ? (
              <OrganizedClustersView
                result={session.triageResult}
                session={session}
                onChooseCollection={chooseCollection}
                onToggleTab={toggleTab}
              />
            ) : (
              <>
            {duplicateCount > 0 && (
              <p className="mb-3 rounded-lg border border-[#dce6f3] bg-[#edf3fb] px-3 py-2 text-xs font-medium text-[#49617f]">
                {duplicateCount} exact{' '}
                {duplicateCount === 1 ? 'duplicate collapsed' : 'duplicates collapsed'}
              </p>
            )}
            {isRestoring && (
              <p className="py-5 text-center text-sm text-[#687786]">
                Restoring saved tabs…
              </p>
            )}
            {tabs.length === 0 && (
              <p className="rounded-xl border border-dashed border-[#cbd4df] bg-white px-4 py-7 text-center text-sm text-[#687786]">
                No inspectable tabs were found. Run a scan to refresh.
              </p>
            )}
            {tabs.length > 0 && visibleGroups.length === 0 && (
              <p className="py-7 text-center text-sm text-[#687786]">
                No tabs match these filters.
              </p>
            )}
            {regularGroups.length > 0 && (
              <div className="space-y-2">
                {regularGroups.map((group) => (
                  <TabGroupRow
                    key={group.normalizedUrl}
                    group={group}
                    selectedIds={selectedIds}
                    onToggleTab={toggleTab}
                    expanded={expandedDuplicateKeys.has(group.normalizedUrl)}
                    onToggleDuplicates={() =>
                      toggleDuplicateDetails(group.normalizedUrl)
                    }
                    onCloseDuplicates={() => closeDuplicates(group)}
                  />
                ))}
              </div>
            )}
            {utilityGroups.length > 0 && (
              <div className="mt-4">
                <h2 className="mb-2 mt-0 text-[11px] font-bold uppercase tracking-[0.12em] text-[#84909d]">
                  Apps & tools · optional
                </h2>
                <div className="space-y-2">
                  {utilityGroups.map((group) => (
                    <TabGroupRow
                      key={group.normalizedUrl}
                      group={group}
                      selectedIds={selectedIds}
                      onToggleTab={toggleTab}
                      expanded={expandedDuplicateKeys.has(group.normalizedUrl)}
                      onToggleDuplicates={() =>
                        toggleDuplicateDetails(group.normalizedUrl)
                      }
                      onCloseDuplicates={() => closeDuplicates(group)}
                    />
                  ))}
                </div>
              </div>
            )}
              </>
            )}
          </section>
        </>
      )}

      {!session && !isRestoring && (
        <div className="flex flex-1 items-center justify-center px-8 pb-12 text-center">
          <p className="max-w-[260px] text-sm leading-6 text-[#718090]">
            Scan your open tabs to create a local inventory. Nothing is sent
            anywhere.
          </p>
        </div>
      )}

      {session && (
        <footer className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-[#e4e9ef] bg-white px-5 py-3.5">
          <div>
            <p className="m-0 text-sm font-semibold text-[#293746]">
              {selectedTabs.length} selected
            </p>
            <p className="m-0 mt-0.5 text-[11px] text-[#738191]">
              {selectedOriginCount} unique{' '}
              {selectedOriginCount === 1 ? 'origin' : 'origins'}
            </p>
          </div>
          <span className="rounded-md bg-[#f1f4f8] px-2.5 py-1.5 text-[11px] font-medium text-[#687786]">
            {session.triageResult ? 'Metadata only' : 'Local only'}
          </span>
          <button
            type="button"
            onClick={organizeSelectedTabs}
            disabled={selectedTabs.length === 0 || isTriaging}
            className="shrink-0 rounded-lg bg-[#315eaa] px-3 py-2 text-xs font-semibold text-white hover:bg-[#274f94] disabled:opacity-60"
          >
            {isTriaging ? 'Organizing…' : 'Organize Selected Tabs'}
          </button>
        </footer>
      )}
    </main>
  );
}

function TabGroupRow({
  group,
  selectedIds,
  onToggleTab,
  expanded,
  onToggleDuplicates,
  onCloseDuplicates,
}: {
  group: DuplicateTabGroup;
  selectedIds: Set<number>;
  onToggleTab: (tabId: number) => void;
  expanded: boolean;
  onToggleDuplicates: () => void;
  onCloseDuplicates: () => void;
}) {
  return (
    <div className="space-y-2">
      <TabRow
        tab={group.canonicalTab}
        checked={selectedIds.has(group.canonicalTab.tabId)}
        onToggle={onToggleTab}
        duplicateCount={group.duplicateTabs.length}
        duplicateExpanded={expanded}
        onToggleDuplicates={onToggleDuplicates}
      />
      {expanded && group.duplicateTabs.length > 0 && (
        <div className="ml-7 space-y-2 border-l-2 border-[#dce4ee] pl-3">
          {group.duplicateTabs.map((tab) => (
            <TabRow
              key={tab.tabId}
              tab={tab}
              checked={selectedIds.has(tab.tabId)}
              onToggle={onToggleTab}
            />
          ))}
          <button
            type="button"
            onClick={onCloseDuplicates}
            className="rounded-md px-2 py-1 text-xs font-medium text-[#9d3e37] hover:bg-[#fff0ef]"
          >
            Close {group.duplicateTabs.length}{' '}
            {group.duplicateTabs.length === 1 ? 'duplicate tab' : 'duplicate tabs'}
          </button>
        </div>
      )}
    </div>
  );
}

function TabRow({
  tab,
  checked,
  onToggle,
  duplicateCount = 0,
  duplicateExpanded = false,
  onToggleDuplicates,
}: {
  tab: InventoryTab;
  checked: boolean;
  onToggle: (tabId: number) => void;
  duplicateCount?: number;
  duplicateExpanded?: boolean;
  onToggleDuplicates?: () => void;
}) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-[#e5e9ef] bg-white px-3 py-3 transition hover:border-[#cbd6e5]">
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={checked}
          onChange={() => onToggle(tab.tabId)}
          className="mt-1 h-4 w-4 shrink-0 accent-[#315eaa]"
        />
        {tab.favIconUrl ? (
          <img
            src={tab.favIconUrl}
            alt=""
            className="mt-0.5 h-4 w-4 shrink-0 rounded-sm"
          />
        ) : (
          <span className="mt-0.5 h-4 w-4 shrink-0 rounded-sm bg-[#edf1f5]" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 break-words line-clamp-2 text-[13px] font-medium text-[#2b3948]">
              {tab.title || tab.url}
            </span>
            {tab.pinned && (
              <span
                aria-label="Pinned tab"
                title="Pinned tab"
                className="shrink-0 text-[11px] text-[#c18726]"
              >
                ◆
              </span>
            )}
          </span>
          <span className="mt-1 block min-w-0 break-all line-clamp-2 text-[11px] text-[#8995a2]">
            {getTabUrlPreview(tab.url)}
          </span>
        </span>
      </label>
      {duplicateCount > 0 && onToggleDuplicates && (
        <button
          type="button"
          aria-expanded={duplicateExpanded}
          onClick={onToggleDuplicates}
          className="shrink-0 rounded-full bg-[#f0f3f7] px-2 py-1 text-[10px] font-medium text-[#647284] hover:bg-[#e6ebf2]"
        >
          {duplicateCount} duplicate{' '}
          {duplicateCount === 1 ? 'tab' : 'tabs'}
        </button>
      )}
    </div>
  );
}
