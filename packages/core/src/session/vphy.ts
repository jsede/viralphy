/**
 * Portable .vphy session JSON serialization and validation.
 * Supports legacy v1 ('1.0.0') and reproducible v2 (schemaVersion: 2) bundles,
 * plus privacy-safe style-template-only exports stripped of sequences, topology, and tip IDs.
 */

import {
  JOURNAL_REGISTRY_REVISION,
  type VphyEmbeddedData,
  type VphyJournalSessionMeta,
  type VphySession,
  type VphySessionV1,
  type VphySessionV2,
  type VphyStableAnnotations,
  type VphyTopologyOp,
  type VphyViewState,
} from '../types.js';
import { computeSourceFingerprint } from '../tree/cladeId.js';
import { getJournalProfile } from '../journals/registry.js';

export function isVphySessionV2(session: VphySession): session is VphySessionV2 {
  return session.schemaVersion === 2;
}

/**
 * Legacy v1 session builder (preserved for backward compatibility with v1 tests).
 */
export function createVphySession(
  name: string,
  viewState: VphyViewState,
  embeddedData?: VphyEmbeddedData
): VphySessionV1 {
  return {
    schemaVersion: '1.0.0',
    createdAt: new Date().toISOString(),
    name,
    viewState,
    embeddedData,
  };
}

export interface CreateVphyV2Input {
  readonly name: string;
  readonly viewState: VphyViewState;
  readonly embeddedData?: VphyEmbeddedData;
  readonly originalTipIds?: readonly string[];
  readonly topologyOps: readonly VphyTopologyOp[];
  readonly stableAnnotations: VphyStableAnnotations;
  readonly persistentSearchQuery?: string;
  readonly sourceCategoryColors?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly journalProfile?: VphyJournalSessionMeta;
}

/**
 * Create a self-contained v2 .vphy session with stable tip-ID clade references,
 * persistent topology ops (including nested focus stack), source fingerprint,
 * locked category colours, and journal profile revision snapshot.
 * Transient hover/brush selections are kept separate from persistent state.
 */
export function createVphySessionV2(input: CreateVphyV2Input): VphySessionV2 {
  const cleanViewState: VphyViewState = {
    ...input.viewState,
    // Never persist transient hover/brush state as authoritative selection
    selectedNodeId: null,
    highlightedTipIds: [],
    searchQuery: input.persistentSearchQuery ?? input.viewState.searchQuery ?? '',
  };

  const journalMeta: VphyJournalSessionMeta | undefined = input.journalProfile
    ? {
        ...input.journalProfile,
        savedProfileSpec:
          input.journalProfile.savedProfileSpec ?? getJournalProfile(input.journalProfile.profileId),
      }
    : input.viewState.journalProfileId
      ? {
          profileId: input.viewState.journalProfileId,
          revision: JOURNAL_REGISTRY_REVISION,
          stage: input.viewState.journalStage ?? null,
          localOverrides: input.viewState.journalRuleOverrides ?? [],
          savedProfileSpec: getJournalProfile(input.viewState.journalProfileId),
        }
      : undefined;

  return {
    schemaVersion: 2,
    createdAt: new Date().toISOString(),
    name: input.name,
    mode: 'self-contained',
    sourceFingerprint: computeSourceFingerprint(input.embeddedData),
    originalTipIds: input.originalTipIds ? [...input.originalTipIds] : undefined,
    topologyOps: [...input.topologyOps],
    stableAnnotations: {
      collapsedClades: input.stableAnnotations.collapsedClades.map((c) => [...c]),
      pinnedMutationBranches: input.stableAnnotations.pinnedMutationBranches.map((c) => [...c]),
      customCladeLabels: input.stableAnnotations.customCladeLabels.map((r) => ({
        tipIds: [...r.tipIds],
        label: r.label,
      })),
      pinnedFocalTipIds: [...input.stableAnnotations.pinnedFocalTipIds],
      studyIsolateTipIds: [...input.stableAnnotations.studyIsolateTipIds],
      ...(input.stableAnnotations.insetCladeTipIds
        ? { insetCladeTipIds: [...input.stableAnnotations.insetCladeTipIds] }
        : {}),
      ...(input.stableAnnotations.overviewHighlightTipIds
        ? { overviewHighlightTipIds: [...input.stableAnnotations.overviewHighlightTipIds] }
        : {}),
    },
    persistentSearchQuery: input.persistentSearchQuery ?? '',
    sourceCategoryColors: input.sourceCategoryColors,
    journalProfile: journalMeta,
    viewState: cleanViewState,
    embeddedData: input.embeddedData,
  };
}

/**
 * Create a privacy-safe "Style template only" .vphy file that strips ALL raw sequences,
 * tree topology, metadata rows, and identifying tip IDs while preserving editorial styling,
 * dimensions, journal profile, track/palette configuration, and formatting preferences.
 */
export function createStyleTemplateVphy(
  name: string,
  viewState: VphyViewState,
  journalProfile?: VphyJournalSessionMeta
): VphySessionV2 {
  const sanitizedStudyIsolates = viewState.studyIsolates
    ? viewState.studyIsolates.mode === 'pinned'
      ? { mode: 'off' as const }
      : {
          mode: viewState.studyIsolates.mode,
          column: viewState.studyIsolates.column,
          values: viewState.studyIsolates.values ? [...viewState.studyIsolates.values] : undefined,
        }
    : null;

  const sanitizedMultiPanel = viewState.multiPanel
    ? {
        mode: viewState.multiPanel.mode,
        orientation: viewState.multiPanel.orientation,
        splitRatio: viewState.multiPanel.splitRatio,
        panelLetterStyle: viewState.multiPanel.panelLetterStyle,
        insetCladeTipIds: [] as readonly string[],
        overviewHighlightTipIds: [] as readonly string[],
        focalLabel: null,
        insetShowTracks: viewState.multiPanel.insetShowTracks,
        insetShowMutations: viewState.multiPanel.insetShowMutations,
        insetTipAlignment: viewState.multiPanel.insetTipAlignment ?? null,
        insetTipFontPt: viewState.multiPanel.insetTipFontPt ?? null,
      }
    : null;

  const sanitizedPackaging = viewState.exportPackaging
    ? {
        mode: viewState.exportPackaging.mode,
        figureNumber: viewState.exportPackaging.figureNumber,
        manuscriptId: null,
        revisionSuffix: null,
        customBasename: null,
      }
    : null;

  const sanitizedViewState: VphyViewState = {
    ...viewState,
    // Strip every dataset-specific / identifying reference
    referenceTipName: null,
    mutationGeneFilter: null,
    studyIsolates: sanitizedStudyIsolates,
    multiPanel: sanitizedMultiPanel,
    exportPackaging: sanitizedPackaging,
    pinnedMutationNodeIds: [],
    customCladeLabels: {},
    collapsedNodeIds: [],
    focalTipIds: [],
    searchQuery: '',
    selectedNodeId: null,
    highlightedTipIds: [],
  };

  const journalMeta: VphyJournalSessionMeta | undefined = journalProfile
    ? {
        ...journalProfile,
        savedProfileSpec:
          journalProfile.savedProfileSpec ?? getJournalProfile(journalProfile.profileId),
      }
    : viewState.journalProfileId
      ? {
          profileId: viewState.journalProfileId,
          revision: JOURNAL_REGISTRY_REVISION,
          stage: viewState.journalStage ?? null,
          localOverrides: viewState.journalRuleOverrides ?? [],
          savedProfileSpec: getJournalProfile(viewState.journalProfileId),
        }
      : undefined;

  return {
    schemaVersion: 2,
    createdAt: new Date().toISOString(),
    name: `${name} (Style Template)`,
    mode: 'style-template',
    sourceFingerprint: null,
    topologyOps: [],
    stableAnnotations: {
      collapsedClades: [],
      pinnedMutationBranches: [],
      customCladeLabels: [],
      pinnedFocalTipIds: [],
      studyIsolateTipIds: [],
      insetCladeTipIds: [],
      overviewHighlightTipIds: [],
    },
    persistentSearchQuery: '',
    journalProfile: journalMeta,
    viewState: sanitizedViewState,
  };
}

export interface EmbeddedDataDisclosureSummary {
  readonly includedClasses: readonly string[];
  readonly approxBytes: number;
  readonly formattedSize: string;
}

export function estimateEmbeddedDataSummary(
  embedded?: VphyEmbeddedData | null
): EmbeddedDataDisclosureSummary {
  if (!embedded) {
    return { includedClasses: [], approxBytes: 0, formattedSize: '0 B' };
  }
  const classes: string[] = [];
  let bytes = 0;
  const countStr = (s?: string) => (s ? new TextEncoder().encode(s).length : 0);

  if (embedded.treeText) {
    classes.push(`Tree (${embedded.treeFormat.toUpperCase()})`);
    bytes += countStr(embedded.treeText);
  }
  if (embedded.metadataText) {
    classes.push('Metadata table');
    bytes += countStr(embedded.metadataText);
  }
  if (embedded.fastaText) {
    classes.push('Sequence alignment (FASTA)');
    bytes += countStr(embedded.fastaText);
  }
  if (embedded.gff3Text) {
    classes.push('Genome annotation (GFF3)');
    bytes += countStr(embedded.gff3Text);
  }
  if (embedded.recombinationText) {
    classes.push('Recombination intervals');
    bytes += countStr(embedded.recombinationText);
  }

  const formattedSize =
    bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
      : bytes >= 1024
        ? `${(bytes / 1024).toFixed(1)} KB`
        : `${bytes} B`;

  return { includedClasses: classes, approxBytes: bytes, formattedSize };
}

export function serializeVphySession(session: VphySession): string {
  return JSON.stringify(session, null, 2);
}

export function parseVphySession(rawJson: string): VphySession {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`Invalid .vphy JSON: ${(err as Error).message}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid .vphy file: expected JSON object.');
  }
  const obj = parsed as Record<string, unknown>;
  const version = obj.schemaVersion;

  if (version === '1.0.0') {
    if (!obj.viewState || typeof obj.viewState !== 'object') {
      throw new Error('Invalid .vphy v1 file: missing viewState.');
    }
    return obj as unknown as VphySessionV1;
  }

  if (version === 2) {
    if (!obj.viewState || typeof obj.viewState !== 'object') {
      throw new Error('Invalid .vphy v2 file: missing viewState.');
    }
    const mode = obj.mode;
    if (mode !== 'self-contained' && mode !== 'style-template') {
      throw new Error(`Invalid .vphy v2 file: unsupported mode "${String(mode)}".`);
    }
    if (!Array.isArray(obj.topologyOps)) {
      throw new Error('Invalid .vphy v2 file: topologyOps must be an array.');
    }
    if (!obj.stableAnnotations || typeof obj.stableAnnotations !== 'object') {
      throw new Error('Invalid .vphy v2 file: missing stableAnnotations.');
    }
    const sa = obj.stableAnnotations as Record<string, unknown>;
    if (
      !Array.isArray(sa.collapsedClades) ||
      !Array.isArray(sa.pinnedMutationBranches) ||
      !Array.isArray(sa.customCladeLabels) ||
      !Array.isArray(sa.pinnedFocalTipIds) ||
      !Array.isArray(sa.studyIsolateTipIds)
    ) {
      throw new Error('Invalid .vphy v2 file: malformed stableAnnotations fields.');
    }
    if (mode === 'self-contained') {
      const ed = obj.embeddedData as Record<string, unknown> | undefined;
      if (!ed || typeof ed.treeText !== 'string' || !ed.treeText.trim()) {
        throw new Error('Invalid self-contained .vphy v2 file: missing embeddedData.treeText.');
      }
    }
    return obj as unknown as VphySessionV2;
  }

  throw new Error(`Unsupported .vphy schemaVersion: ${String(version)}`);
}
