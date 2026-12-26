import type {
  TriageCluster,
  TriageDuplicateGroup,
  TriageResult,
} from '../types';

export function toggleTabSelection(
  selectedTabIds: number[],
  tabId: number,
): number[] {
  return selectedTabIds.includes(tabId)
    ? selectedTabIds.filter((selectedId) => selectedId !== tabId)
    : [...selectedTabIds, tabId];
}

export function selectClusterCollection(
  cluster: TriageCluster,
  duplicateGroups: TriageDuplicateGroup[],
  visibleTabIds: number[] = cluster.tab_ids,
): number[] {
  const selected = new Set(
    cluster.tab_ids.filter((tabId) => visibleTabIds.includes(tabId)),
  );
  const inCluster = new Set(cluster.tab_ids);

  for (const group of duplicateGroups) {
    const membersInCluster = group.tab_ids.filter((tabId) =>
      inCluster.has(tabId),
    );
    if (membersInCluster.length < 2) continue;
    membersInCluster.forEach((tabId) => selected.delete(tabId));
    if (inCluster.has(group.canonical_tab_id) &&
      visibleTabIds.includes(group.canonical_tab_id)) {
      selected.add(group.canonical_tab_id);
    }
  }

  return visibleTabIds.filter((tabId) => selected.has(tabId));
}

export function triageDefaultSelection(
  existingSelection: number[],
  intents: TriageResult['tab_intents'],
  duplicateGroups: TriageDuplicateGroup[],
): number[] {
  const eligible = new Set(
    intents
      .filter(
        ({ intent }) => intent === 'research' || intent === 'reference_docs',
      )
      .map(({ tab_id }) => tab_id)
      .filter((tabId) => existingSelection.includes(tabId)),
  );
  for (const group of duplicateGroups) {
    const members = group.tab_ids.filter((tabId) => eligible.has(tabId));
    if (members.length < 2) continue;
    members.forEach((tabId) => eligible.delete(tabId));
    if (members.includes(group.canonical_tab_id)) {
      eligible.add(group.canonical_tab_id);
    }
  }
  return existingSelection.filter((tabId) => eligible.has(tabId));
}
