/**
 * Typed Worker RPC boundary between @viralphy/web UI and @viralphy/core compute worker.
 * Designed as a clean serializable message protocol ready for future WASM drop-in replacement.
 */

import type {
  AlignmentData,
  GenomeFeature,
  MetadataTable,
  ParsimonyResult,
  PhyloTree,
  RecombinationInterval,
  RootOptimizationObjective,
  RootOptimizationResult,
  TemporalResult,
  TreeSearchMatch,
  TreeSourceFormat,
} from '@viralphy/core';

export type WorkerRequestPayload =
  | { readonly type: 'parseTree'; readonly text: string; readonly formatHint?: TreeSourceFormat }
  | { readonly type: 'parseMetadata'; readonly text: string; readonly tree: PhyloTree | null }
  | { readonly type: 'parseFasta'; readonly text: string }
  | { readonly type: 'parseGff3'; readonly text: string }
  | { readonly type: 'parseRecombination'; readonly text: string }
  | { readonly type: 'midpointRoot'; readonly tree: PhyloTree }
  | { readonly type: 'rerootAtBranch'; readonly tree: PhyloTree; readonly childNodeIndex: number; readonly fraction: number }
  | { readonly type: 'ladderize'; readonly tree: PhyloTree; readonly direction: 'up' | 'down' }
  | { readonly type: 'extractSubtree'; readonly tree: PhyloTree; readonly cladeNodeIndex: number }
  | { readonly type: 'pruneTips'; readonly tree: PhyloTree; readonly tipIndices: readonly number[] }
  | { readonly type: 'computeTemporal'; readonly tree: PhyloTree; readonly dateByTipName: Record<string, number> }
  | {
      readonly type: 'optimizeBestFitRoot';
      readonly tree: PhyloTree;
      readonly dateByTipName: Record<string, number>;
      readonly objective: RootOptimizationObjective;
    }
  | {
      readonly type: 'reconstructParsimony';
      readonly tree: PhyloTree;
      readonly alignment: AlignmentData;
      readonly features: readonly GenomeFeature[];
      readonly referenceTipName?: string | null;
    }
  | {
      readonly type: 'searchTree';
      readonly tree: PhyloTree;
      readonly query: string;
      readonly metadata: MetadataTable | null;
    }
  | {
      readonly type: 'serializeTree';
      readonly tree: PhyloTree;
      readonly format: 'newick' | 'nexus';
    };

export interface WorkerRequestEnvelope {
  readonly id: number;
  readonly payload: WorkerRequestPayload;
}

export type WorkerResultMap = {
  parseTree: { readonly tree: PhyloTree; readonly autoMetadata: MetadataTable | null };
  parseMetadata: { readonly metadata: MetadataTable };
  parseFasta: { readonly alignment: AlignmentData };
  parseGff3: { readonly features: readonly GenomeFeature[] };
  parseRecombination: { readonly recombination: readonly RecombinationInterval[] };
  midpointRoot: { readonly tree: PhyloTree };
  rerootAtBranch: { readonly tree: PhyloTree };
  ladderize: { readonly tree: PhyloTree };
  extractSubtree: { readonly tree: PhyloTree };
  pruneTips: { readonly tree: PhyloTree };
  computeTemporal: { readonly temporal: TemporalResult };
  optimizeBestFitRoot: { readonly optimization: RootOptimizationResult };
  reconstructParsimony: { readonly parsimony: ParsimonyResult };
  searchTree: { readonly matches: readonly TreeSearchMatch[] };
  serializeTree: { readonly text: string };
};

export type WorkerResponseEnvelope =
  | {
      readonly id: number;
      readonly ok: true;
      readonly elapsedMs: number;
      readonly result: WorkerResultMap[keyof WorkerResultMap];
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly elapsedMs: number;
      readonly error: string;
    };
