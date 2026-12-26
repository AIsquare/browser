import { describe, expect, it } from 'vitest';
import type { TriageCluster, TriageDuplicateGroup } from '../types';
import {
  selectClusterCollection,
  toggleTabSelection,
  triageDefaultSelection,
} from './triageSelectionService';

const cluster: TriageCluster = {
  cluster_id: 'cluster-a',
  label: 'Browser architecture',
  summary: 'Browser architecture references.',
  tab_ids: [1, 2, 3],
  source_type_counts: { web_article: 2, paper: 1 },
};

const duplicates: TriageDuplicateGroup[] = [
  {
    group_id: 'exact-a',
    kind: 'exact',
    canonical_tab_id: 1,
    tab_ids: [1, 2],
    reason: 'Identical normalized URL.',
  },
];

describe('organized tab selection state', () => {
  it('selects one topic collection and keeps only canonical duplicate tabs', () => {
    expect(selectClusterCollection(cluster, duplicates)).toEqual([1, 3]);
  });

  it('respects a source filter when selecting a topic collection', () => {
    expect(selectClusterCollection(cluster, duplicates, [2])).toEqual([]);
    expect(selectClusterCollection(cluster, duplicates, [1, 3])).toEqual([
      1, 3,
    ]);
  });

  it('selects research/reference tabs only and keeps canonical duplicates', () => {
    expect(
      triageDefaultSelection(
        [1, 2, 3, 4],
        [
          { tab_id: 1, intent: 'research', source_type: 'paper' },
          { tab_id: 2, intent: 'research', source_type: 'web_article' },
          {
            tab_id: 3,
            intent: 'personal_entertainment',
            source_type: 'web_article',
          },
          { tab_id: 4, intent: 'reference_docs', source_type: 'web_article' },
        ],
        duplicates,
      ),
    ).toEqual([1, 4]);
  });

  it('allows the user to individually keep or uncheck a duplicate', () => {
    expect(toggleTabSelection([1], 2)).toEqual([1, 2]);
    expect(toggleTabSelection([1, 2], 2)).toEqual([1]);
  });
});
