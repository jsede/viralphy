/**
 * Dedicated Web Worker executing all @viralphy/core parsing, tree manipulation,
 * Temporal optimization, and Fitch parsimony mutation mapping off the UI main thread.
 */

import {
  computeTemporalRegression,
  extractAnnotationMetadata,
  extractSubtree,
  ladderizeTree,
  midpointRoot,
  optimizeBestFitRoot,
  parseFasta,
  parseGff3,
  parseMetadataTable,
  parseRecombinationTsv,
  parseTree,
  pruneTips,
  reconstructParsimonyMutations,
  rerootAtBranch,
  searchTree,
  serializeNewick,
  serializeNexus,
} from '@viralphy/core';
import type { WorkerRequestEnvelope, WorkerResponseEnvelope, WorkerResultMap } from './protocol.js';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<WorkerRequestEnvelope>) => {
  const { id, payload } = event.data;
  const t0 = performance.now();

  try {
    let result: WorkerResultMap[keyof WorkerResultMap];

    switch (payload.type) {
      case 'parseTree': {
        const tree = parseTree(payload.text, payload.formatHint);
        const autoMetadata = extractAnnotationMetadata(tree);
        result = { tree, autoMetadata };
        break;
      }
      case 'parseMetadata': {
        const metadata = parseMetadataTable(payload.text, payload.tree);
        result = { metadata };
        break;
      }
      case 'parseFasta': {
        const alignment = parseFasta(payload.text);
        result = { alignment };
        break;
      }
      case 'parseGff3': {
        const features = parseGff3(payload.text);
        result = { features };
        break;
      }
      case 'parseRecombination': {
        const recombination = parseRecombinationTsv(payload.text);
        result = { recombination };
        break;
      }
      case 'midpointRoot': {
        const tree = midpointRoot(payload.tree);
        result = { tree };
        break;
      }
      case 'rerootAtBranch': {
        const tree = rerootAtBranch(payload.tree, payload.childNodeIndex, payload.fraction);
        result = { tree };
        break;
      }
      case 'ladderize': {
        const tree = ladderizeTree(payload.tree, payload.direction);
        result = { tree };
        break;
      }
      case 'extractSubtree': {
        const tree = extractSubtree(payload.tree, payload.cladeNodeIndex);
        result = { tree };
        break;
      }
      case 'pruneTips': {
        const tree = pruneTips(payload.tree, payload.tipIndices);
        result = { tree };
        break;
      }
      case 'computeTemporal': {
        const temporal = computeTemporalRegression(payload.tree, payload.dateByTipName);
        result = { temporal };
        break;
      }
      case 'optimizeBestFitRoot': {
        const optimization = optimizeBestFitRoot(
          payload.tree,
          payload.dateByTipName,
          payload.objective
        );
        result = { optimization };
        break;
      }
      case 'reconstructParsimony': {
        const parsimony = reconstructParsimonyMutations(
          payload.tree,
          payload.alignment,
          payload.features,
          payload.referenceTipName
        );
        result = { parsimony };
        break;
      }
      case 'searchTree': {
        const matches = searchTree(payload.tree, payload.query, payload.metadata);
        result = { matches };
        break;
      }
      case 'serializeTree': {
        const text =
          payload.format === 'nexus'
            ? serializeNexus(payload.tree)
            : serializeNewick(payload.tree, { includeAnnotations: true });
        result = { text };
        break;
      }
    }

    const response: WorkerResponseEnvelope = {
      id,
      ok: true,
      elapsedMs: performance.now() - t0,
      result,
    };
    workerScope.postMessage(response);
  } catch (err) {
    const response: WorkerResponseEnvelope = {
      id,
      ok: false,
      elapsedMs: performance.now() - t0,
      error: err instanceof Error ? err.message : String(err),
    };
    workerScope.postMessage(response);
  }
};
