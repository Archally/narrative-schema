// SPDX-License-Identifier: Apache-2.0
import type { ResolvedSceneBudget } from './stage-metadata.mjs';

type Row = Record<string, unknown>;

interface Source {
  file: string;
  path: string;
  pointerLabel: string;
}

export interface StagePerformanceFinding extends Source {
  code:
    | 'block_edit_breaks_parenthetical'
    | 'block_edit_control_block'
    | 'block_edit_cross_segment'
    | 'block_edit_empties_scene'
    | 'block_edit_foreign_target'
    | 'block_edit_id_collision'
    | 'block_edit_not_contiguous'
    | 'block_edit_out_of_order'
    | 'block_edit_overlap'
    | 'block_edit_recursive'
    | 'block_edit_unvisited'
    | 'cast_track_duties_may_overlap'
    | 'interaction_anchor_dropped'
    | 'interaction_anchor_unavailable'
    | 'interaction_anchor_words_missing'
    | 'screenplay_block_two_word_sources'
    | 'screenplay_block_without_words'
    | 'screenplay_line_named_twice'
    | 'stage_cue_number_duplicate'
    | 'variant_effective_sequence_mismatch';
  severity: 'error' | 'warning';
  section: 'cross' | 'warnings';
  layer: 'structure' | 'reference';
  message: string;
  delivery_id?: string;
  language?: string;
  witness_visit?: number;
  related?: readonly Source[];
}

interface AuthoredStageBlock {
  id: string;
  row: Row;
  source: Source;
  segment_ref: string | null;
  edit: Source | null;
}

interface EffectiveStageBlock extends AuthoredStageBlock {
  speakers: readonly string[];
  words: { text: string; source: Source } | null;
}

interface EffectiveStageInteraction {
  row: Row;
  source: Source;
  position: number | undefined;
  instruction_kind: 'prompt' | 'direction' | 'anchor';
  prompt: string | null;
  direction: string | null;
  words_source: Source | null;
  causes_event_refs: readonly string[];
}

interface EffectiveStageVisit {
  scene_id: string;
  arrival: string | null;
  departure: string | null;
  visitNumber: number;
  entry_segment: string | null;
  played_segments: readonly string[] | undefined;
  blocks: readonly EffectiveStageBlock[];
  scene_interactions: readonly EffectiveStageInteraction[];
  anchored_interactions: readonly EffectiveStageInteraction[];
  budget: ResolvedSceneBudget;
}

interface EffectiveStageDelivery {
  delivery_id: string | null;
  language: string | null;
  sequence_group: string | null;
  source: Source | null;
  visits: readonly EffectiveStageVisit[];
  valid_edit_sequence: boolean;
}

export declare function resolveEffectiveStageDeliveries(
  release: unknown,
  pointers: readonly { label: string; status: string; content?: unknown; location: { file: string } }[],
  options?: { selections?: readonly {
    delivery_id?: string | null; language?: string | null; visits: readonly unknown[];
  }[] },
): {
  findings: StagePerformanceFinding[];
  deliveries: readonly EffectiveStageDelivery[];
  replacementOwners: ReadonlyMap<string, readonly { delivery_id: string | null; language: string | null; scene_id: string | null; block: AuthoredStageBlock }[]>;
};
