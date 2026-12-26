export type SourceType =
  | 'youtube'
  | 'github_repo'
  | 'paper'
  | 'web_article'
  | 'app_utility';

export interface InventoryTab {
  tabId: number;
  windowId: number;
  url: string;
  normalizedUrl: string;
  origin: string;
  title: string;
  favIconUrl?: string;
  pinned: boolean;
  active: boolean;
  discarded: boolean;
  capturedAt: string;
  sourceType: SourceType;
}

export type TriageIntent =
  | 'research'
  | 'reference_docs'
  | 'personal_entertainment'
  | 'shopping_misc'
  | 'app_utility';

export interface TriageCluster {
  cluster_id: string;
  label: string;
  summary: string;
  tab_ids: number[];
  source_type_counts: Record<string, number>;
}

export interface TriageDuplicateGroup {
  group_id: string;
  kind: 'exact' | 'semantic';
  canonical_tab_id: number;
  tab_ids: number[];
  reason: string;
}

export interface TriageResult {
  triage_id: string;
  tab_intents: Array<{
    tab_id: number;
    intent: TriageIntent;
    source_type: string;
  }>;
  clusters: TriageCluster[];
  entertainment_tab_ids: number[];
  utility_tab_ids: number[];
  duplicate_groups: TriageDuplicateGroup[];
  unclustered_tab_ids: number[];
  stats: {
    tab_count: number;
    batch_count: number;
    classified_count: number;
    cluster_count: number;
    exact_duplicate_group_count: number;
    semantic_duplicate_group_count: number;
  };
}

export interface CaptureSession {
  captureSessionId: string;
  capturedAt: string;
  tabs: InventoryTab[];
  selectedTabIds: number[];
  selectedClusterId?: string;
  triageResult?: TriageResult;
}
