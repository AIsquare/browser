import type { InventoryTab } from '../types';

export interface DuplicateTabGroup {
  normalizedUrl: string;
  canonicalTab: InventoryTab;
  duplicateTabs: InventoryTab[];
}

function canonicalPriority(tab: InventoryTab): number {
  if (tab.active) return 2;
  return tab.discarded ? 0 : 1;
}

export function groupExactDuplicates(
  tabs: InventoryTab[],
): DuplicateTabGroup[] {
  const groupedTabs = new Map<string, InventoryTab[]>();

  for (const tab of tabs) {
    const group = groupedTabs.get(tab.normalizedUrl);
    if (group) {
      group.push(tab);
    } else {
      groupedTabs.set(tab.normalizedUrl, [tab]);
    }
  }

  return [...groupedTabs].map(([normalizedUrl, groupTabs]) => {
    const rankedTabs = [...groupTabs].sort(
      (left, right) => canonicalPriority(right) - canonicalPriority(left),
    );
    return {
      normalizedUrl,
      canonicalTab: rankedTabs[0],
      duplicateTabs: rankedTabs.slice(1),
    };
  });
}

export function countCollapsedDuplicates(groups: DuplicateTabGroup[]): number {
  return groups.reduce((count, group) => count + group.duplicateTabs.length, 0);
}
