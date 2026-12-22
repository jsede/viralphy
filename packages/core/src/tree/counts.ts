/**
 * Explicit four-scope count computation (Source / Active Tree / Rendered View / Export)
 * and privacy-safe technical diagnostics report builder (zero tip IDs, sequences, or file paths).
 */

import {
  JOURNAL_REGISTRY_REVISION,
  VIRALPHY_BUILD_ID,
  VIRALPHY_VERSION,
  type JournalProfileId,
  type MetadataTable,
  type PhyloTree,
  type ScopedViewCounts,
  type TreeLayoutMode,
} from '../types.js';
import type { TreeSearchMatch } from './ops.js';

export interface ScopedCountsInput {
  readonly sourceTree: PhyloTree | null;
  readonly activeTree: PhyloTree | null;
  readonly metadata: MetadataTable | null;
  readonly dateByTipName: Readonly<Record<string, number>>;
  readonly searchQuery: string;
  readonly searchMatches: readonly TreeSearchMatch[];
  readonly renderedStats?: {
    readonly renderedTips: number;
    readonly visibleTipLabels: number;
    readonly totalFocalCandidates: number;
    readonly collapsedClades: number;
    readonly collapsedUnderlyingTips?: number;
  } | null;
  readonly exportStats?: {
    readonly renderedTips: number;
    readonly visibleTipLabels: number;
    readonly includeSelections: boolean;
  } | null;
}

export function computeScopedCounts(input: ScopedCountsInput): ScopedViewCounts {
  const active = input.activeTree;
  const source = input.sourceTree ?? active;
  const meta = input.metadata;

  // 1. Source scope (original import join quality)
  const sourceTotalTips = source?.tipCount ?? 0;
  let sourceMatchedTips = 0;
  const sourceUnmatchedNames: string[] = [];
  if (source && meta) {
    for (let i = 0; i < source.tipIndices.length; i++) {
      const tipName = source.names[source.tipIndices[i]!] ?? '';
      if (tipName && Object.prototype.hasOwnProperty.call(meta.rowsByTipName, tipName)) {
        sourceMatchedTips++;
      } else if (tipName) {
        sourceUnmatchedNames.push(tipName);
      }
    }
  }

  // 2. Active tree scope (after focus/prune, before visual collapse)
  const activeTotalTips = active?.tipCount ?? 0;
  let activeMatchedTips = 0;
  const activeUnmatchedNames: string[] = [];
  let activeDatedTips = 0;
  if (active) {
    for (let i = 0; i < active.tipIndices.length; i++) {
      const tipName = active.names[active.tipIndices[i]!] ?? '';
      if (tipName) {
        if (meta && Object.prototype.hasOwnProperty.call(meta.rowsByTipName, tipName)) {
          activeMatchedTips++;
        } else if (meta) {
          activeUnmatchedNames.push(tipName);
        }
        if (
          Object.prototype.hasOwnProperty.call(input.dateByTipName, tipName) &&
          Number.isFinite(input.dateByTipName[tipName])
        ) {
          activeDatedTips++;
        }
      }
    }
  }

  const isSubset = source !== null && active !== null && active.tipCount < source.tipCount;

  // 3. Rendered view scope (after visual collapse & label thinning)
  const renderedUnits = input.renderedStats?.renderedTips ?? activeTotalTips;
  const collapsedCladeUnits = input.renderedStats?.collapsedClades ?? 0;
  const collapsedUnderlyingTips =
    input.renderedStats?.collapsedUnderlyingTips ??
    Math.max(0, activeTotalTips - Math.max(0, renderedUnits - collapsedCladeUnits));
  const visibleTips = Math.max(0, renderedUnits - collapsedCladeUnits);
  const visibleLabels = input.renderedStats?.visibleTipLabels ?? 0;
  const totalFocalCandidates = input.renderedStats?.totalFocalCandidates ?? 0;

  // 4. Export scope
  const exportMode: 'Clean Figure' | 'Current View' = input.exportStats?.includeSelections
    ? 'Current View'
    : 'Clean Figure';
  const exportRenderedUnits = input.exportStats?.renderedTips ?? renderedUnits;
  const exportVisibleLabels = input.exportStats?.visibleTipLabels ?? visibleLabels;
  const tipWord = activeTotalTips === 1 ? 'tip' : 'tips';
  const labelWord = exportVisibleLabels === 1 ? 'label' : 'labels';
  const summaryText = `${activeTotalTips.toLocaleString('en-US')} ${tipWord} · ${exportVisibleLabels.toLocaleString('en-US')} ${labelWord} · ${exportMode}`;

  return {
    source: {
      totalTips: sourceTotalTips,
      matchedTips: sourceMatchedTips,
      unmatchedTips: sourceUnmatchedNames.length,
      unmatchedTipNames: sourceUnmatchedNames,
      duplicateMetadataCount: meta?.matchReport.duplicateMetadataIds.length ?? 0,
      totalMetadataRows: meta?.rawRowCount ?? 0,
    },
    active: {
      totalTips: activeTotalTips,
      matchedTips: activeMatchedTips,
      unmatchedTips: activeUnmatchedNames.length,
      unmatchedTipNames: activeUnmatchedNames,
      datedTips: activeDatedTips,
      searchHitCount: input.searchMatches.length,
      searchQuery: input.searchQuery.trim(),
      zeroLengthBranches: active?.diagnostics.zeroLengthBranchCount ?? 0,
      isSubset,
    },
    rendered: {
      visibleGraphicalUnits: renderedUnits,
      visibleTips,
      collapsedCladeUnits,
      collapsedUnderlyingTips,
      visibleLabels,
      totalFocalCandidates,
    },
    exportScope: {
      activeTips: activeTotalTips,
      renderedUnits: exportRenderedUnits,
      visibleLabels: exportVisibleLabels,
      mode: exportMode,
      summaryText,
    },
  };
}

export interface PrivacySafeTechReportInput {
  readonly counts: ScopedViewCounts;
  readonly layoutMode: TreeLayoutMode;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly visibleTrackCount: number;
  readonly hasAlignment: boolean;
  readonly alignmentLength?: number | null;
  readonly journalProfileId: JournalProfileId;
  readonly journalStage?: string | null;
  readonly journalRegistryRevision?: string;
  readonly viewRevision: number;
  readonly lastWorkerParseMs: number;
  readonly lastLayoutMs: number;
  readonly userAgent?: string;
  readonly viewportPx?: readonly [number, number] | null;
}

/**
 * Generate a strictly privacy-safe diagnostic summary containing aggregate counts,
 * environment metadata, and registry/build versions ONLY — zero tip IDs, sequences, or file paths.
 */
export function buildPrivacySafeTechReport(input: PrivacySafeTechReportInput): string {
  const lines = [
    `viralphy Technical Diagnostics (Privacy-Safe)`,
    `Build: ${VIRALPHY_BUILD_ID} (v${VIRALPHY_VERSION})`,
    `Journal Registry Revision: ${input.journalRegistryRevision ?? JOURNAL_REGISTRY_REVISION}`,
    `Committed View Revision: r${input.viewRevision}`,
    `Layout: ${input.layoutMode} (${Math.round(input.widthMm)} × ${Math.round(input.heightMm)} mm)`,
    `Publication Target: ${input.journalProfileId}${input.journalStage ? ` [${input.journalStage}]` : ''}`,
    `Source Scope: ${input.counts.source.totalTips} tips (${input.counts.source.matchedTips} matched, ${input.counts.source.duplicateMetadataCount} duplicate IDs)`,
    `Active Tree Scope: ${input.counts.active.totalTips} tips (${input.counts.active.matchedTips} matched, ${input.counts.active.datedTips} dated, ${input.counts.active.zeroLengthBranches} zero-len branches${input.counts.active.isSubset ? ', subset active' : ''})`,
    `Rendered Scope: ${input.counts.rendered.visibleGraphicalUnits} graphical units (${input.counts.rendered.visibleTips} tips, ${input.counts.rendered.collapsedCladeUnits} collapsed clades covering ${input.counts.rendered.collapsedUnderlyingTips} tips, ${input.counts.rendered.visibleLabels} labels)`,
    `Export Scope: ${input.counts.exportScope.summaryText}`,
    `Layers: ${input.visibleTrackCount} metadata track(s), alignment=${input.hasAlignment ? `${input.alignmentLength ?? 0} sites` : 'none'}`,
    `Timings: worker=${input.lastWorkerParseMs.toFixed(1)} ms, layout=${input.lastLayoutMs.toFixed(1)} ms`,
  ];
  if (input.viewportPx) {
    lines.push(`Viewport: ${input.viewportPx[0]}×${input.viewportPx[1]} px`);
  }
  if (input.userAgent) {
    lines.push(`Browser: ${input.userAgent}`);
  }
  return lines.join('\n');
}
