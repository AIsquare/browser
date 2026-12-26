import { useMemo, useState } from 'react';
import type {
  CaptureSession,
  InventoryTab,
  SourceType,
  TriageCluster,
  TriageDuplicateGroup,
  TriageResult,
} from '../types';
import { selectClusterCollection } from '../services/triageSelectionService';
import { getTabUrlPreview } from '../services/tabUrlPresentation';

const RESEARCH_SOURCE_TYPES: Array<{
  value: SourceType | 'all';
  label: string;
}> = [
  { value: 'all', label: 'All' },
  { value: 'web_article', label: 'Blogs' },
  { value: 'paper', label: 'Papers' },
  { value: 'github_repo', label: 'Repos' },
  { value: 'youtube', label: 'Videos' },
];

export default function OrganizedClustersView({
  result,
  session,
  onChooseCollection,
  onToggleTab,
}: {
  result: TriageResult;
  session: CaptureSession;
  onChooseCollection: (cluster: TriageCluster, tabIds: number[]) => void;
  onToggleTab: (tabId: number) => void;
}) {
  const [activeSourceFilter, setActiveSourceFilter] = useState<
    SourceType | 'all'
  >('all');
  const [expandedDuplicateGroups, setExpandedDuplicateGroups] = useState<
    Set<string>
  >(() => new Set());
  const tabsById = useMemo(
    () => new Map(session.tabs.map((tab) => [tab.tabId, tab])),
    [session.tabs],
  );
  const sourceCounts = useMemo(() => {
    const counts = new Map<SourceType, number>();
    for (const cluster of result.clusters) {
      for (const [sourceType, count] of Object.entries(
        cluster.source_type_counts,
      )) {
        counts.set(
          sourceType as SourceType,
          (counts.get(sourceType as SourceType) ?? 0) + count,
        );
      }
    }
    return counts;
  }, [result.clusters]);
  const entertainmentIds = result.tab_intents
    .filter(({ intent }) =>
      intent === 'personal_entertainment' || intent === 'shopping_misc',
    )
    .map(({ tab_id }) => tab_id);
  const utilityIds = [
    ...new Set([
      ...result.utility_tab_ids,
      ...session.tabs
        .filter((tab) => tab.sourceType === 'app_utility')
        .map((tab) => tab.tabId),
    ]),
  ];
  const unclusteredIds = result.unclustered_tab_ids.filter(
    (tabId) => !utilityIds.includes(tabId),
  );

  function toggleDuplicateGroup(groupId: string) {
    setExpandedDuplicateGroups((expanded) => {
      const next = new Set(expanded);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function renderTab(tabId: number, duplicateGroup?: TriageDuplicateGroup) {
    const tab = tabsById.get(tabId);
    if (!tab) return null;
    const duplicateExpanded =
      duplicateGroup !== undefined &&
      expandedDuplicateGroups.has(duplicateGroup.group_id);
    const relatedTabs =
      duplicateGroup?.tab_ids.filter((relatedId) => relatedId !== tabId) ?? [];

    return (
      <div key={tabId} className="rounded-lg border border-[#e5e9ef] bg-white">
        <div className="flex items-start gap-2 px-3 py-2.5">
          <input
            type="checkbox"
            checked={session.selectedTabIds.includes(tabId)}
            onChange={() => onToggleTab(tabId)}
            aria-label={`Select ${tab.title}`}
            className="mt-1 h-4 w-4 shrink-0 accent-[#315eaa]"
          />
          <span className="min-w-0 flex-1">
            <span className="block min-w-0 break-words line-clamp-2 text-xs font-medium text-[#2b3948]">
              {tab.title || tab.url}
            </span>
            <span className="mt-0.5 block min-w-0 break-all line-clamp-2 text-[10px] text-[#8995a2]">
              {getTabUrlPreview(tab.url)}
            </span>
          </span>
          {duplicateGroup && (
            <button
              type="button"
              onClick={() => toggleDuplicateGroup(duplicateGroup.group_id)}
              aria-expanded={duplicateExpanded}
              className="shrink-0 rounded-full bg-[#f0f3f7] px-2 py-1 text-[10px] font-medium text-[#647284]"
            >
              {duplicateGroup.kind === 'exact' ? 'Exact' : 'Semantic'} duplicate
              {relatedTabs.length > 1 ? ` · ${relatedTabs.length}` : ''}
            </button>
          )}
        </div>
        {duplicateExpanded && duplicateGroup && (
          <div className="border-t border-[#edf0f4] px-3 py-2">
            <p className="mb-2 mt-0 text-[10px] text-[#768494]">
              {duplicateGroup.reason}
            </p>
            <div className="space-y-2">
              {relatedTabs.map((relatedId) => {
                const relatedTab = tabsById.get(relatedId);
                if (!relatedTab) return null;
                return (
                  <label
                    key={relatedId}
                    className="flex items-start gap-2 rounded-md px-1 py-1"
                  >
                    <input
                      type="checkbox"
                      checked={session.selectedTabIds.includes(relatedId)}
                      onChange={() => onToggleTab(relatedId)}
                      aria-label={`Select duplicate ${relatedTab.title}`}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#315eaa]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block min-w-0 break-words line-clamp-2 text-[11px] font-medium text-[#526172]">
                        {relatedTab.title || relatedTab.url}
                      </span>
                      <span className="block min-w-0 break-all line-clamp-2 text-[10px] text-[#8995a2]">
                        {getTabUrlPreview(relatedTab.url)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderTabList(tabIds: number[]) {
    return (
      <div className="mt-2 space-y-2">
        {tabIds.map((tabId) =>
          renderTab(
            tabId,
            result.duplicate_groups.find((group) =>
              group.tab_ids.includes(tabId),
            ),
          ),
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#e2e8f0] bg-white p-3">
        <div className="flex flex-wrap gap-2">
          {RESEARCH_SOURCE_TYPES.map(({ value, label }) => {
            const count =
              value === 'all'
                ? result.clusters.reduce(
                    (total, cluster) =>
                      total + Object.values(cluster.source_type_counts).reduce(
                        (subtotal, sourceCount) => subtotal + sourceCount,
                        0,
                      ),
                    0,
                  )
                : sourceCounts.get(value) ?? 0;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={activeSourceFilter === value}
                onClick={() => setActiveSourceFilter(value)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-medium ${
                  activeSourceFilter === value
                    ? 'bg-[#263c5c] text-white'
                    : 'bg-[#f3f5f8] text-[#637181]'
                }`}
              >
                {label} {count}
              </button>
            );
          })}
        </div>
        <p className="mb-0 mt-2 text-[10px] leading-4 text-[#8995a2]">
          Organized from tab titles and URLs only; page contents have not been
          evaluated.
        </p>
      </div>

      <fieldset className="space-y-3 border-0 p-0">
        <legend className="mb-2 text-xs font-semibold text-[#465666]">
          Choose one topic collection
        </legend>
        {result.clusters.map((cluster) => {
          const members = cluster.tab_ids.filter((tabId) => {
            if (activeSourceFilter === 'all') return true;
            return tabsById.get(tabId)?.sourceType === activeSourceFilter;
          });
          const sourceSummary = [
            ['web_article', 'Blogs'],
            ['paper', 'Papers'],
            ['github_repo', 'Repos'],
            ['youtube', 'Videos'],
          ]
            .filter(([type]) => (cluster.source_type_counts[type] ?? 0) > 0)
            .map(
              ([type, label]) =>
                `${label} ${cluster.source_type_counts[type]}`,
            )
            .join(' · ');
          return (
            <article
              key={cluster.cluster_id}
              className="min-w-0 rounded-xl border border-[#e1e7ee] bg-[#fbfcfd] p-3"
            >
              <div className="flex items-start gap-2">
                <input
                  type="radio"
                  name="selected-topic-collection"
                  aria-label={`Choose ${cluster.label} collection`}
                  checked={session.selectedClusterId === cluster.cluster_id}
                  onChange={() =>
                    onChooseCollection(
                      cluster,
                      selectClusterCollection(
                        cluster,
                        result.duplicate_groups,
                        members,
                      ),
                    )
                  }
                  className="mt-1 h-4 w-4 accent-[#315eaa]"
                />
                <div className="min-w-0 flex-1">
                  <h3 className="m-0 min-w-0 break-words text-sm font-semibold text-[#293746]">
                    {cluster.label}
                  </h3>
                  <p className="mb-0 mt-1 min-w-0 break-words line-clamp-2 text-xs leading-5 text-[#6d7b8a]">
                    {cluster.summary}
                  </p>
                  <p className="mb-0 mt-1 text-[10px] font-medium text-[#84909d]">
                    {sourceSummary || `${members.length} sources`}
                  </p>
                </div>
                <span className="rounded-full bg-[#edf1f5] px-2 py-1 text-[10px] text-[#687786]">
                  {members.length}
                </span>
              </div>
              {members.length > 0
                ? renderTabList(members)
                : (
                    <p className="mb-0 mt-3 text-xs text-[#8a96a3]">
                      No sources match this filter.
                    </p>
                  )}
            </article>
          );
        })}
      </fieldset>

      {entertainmentIds.length > 0 && (
        <details className="rounded-xl border border-[#e5e9ef] bg-white px-3 py-2.5">
          <summary className="cursor-pointer text-xs font-medium text-[#667584]">
            Personal, entertainment & shopping · {entertainmentIds.length}
          </summary>
          {renderTabList(entertainmentIds)}
        </details>
      )}
      {utilityIds.length > 0 && (
        <details className="rounded-xl border border-[#e5e9ef] bg-white px-3 py-2.5">
          <summary className="cursor-pointer text-xs font-medium text-[#667584]">
            Apps & tools · {utilityIds.length}
          </summary>
          {renderTabList(utilityIds)}
        </details>
      )}
      {unclusteredIds.length > 0 && (
        <details className="rounded-xl border border-[#e5e9ef] bg-white px-3 py-2.5">
          <summary className="cursor-pointer text-xs font-medium text-[#667584]">
            Unclustered research & reference · {unclusteredIds.length}
          </summary>
          {renderTabList(unclusteredIds)}
        </details>
      )}
    </div>
  );
}
