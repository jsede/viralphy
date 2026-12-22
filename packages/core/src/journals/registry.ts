/**
 * Static, schema-validated Journal Profile registry bundled locally in @viralphy/core.
 * Zero runtime network lookups; publisher guide URLs open only on explicit user click.
 */

import rawRegistry from './registry.json';
import type {
  JournalProfileId,
  JournalProfileSpec,
  JournalRegistry,
} from '../types.js';

export function validateJournalRegistry(data: unknown): JournalRegistry {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid journal registry: expected JSON object.');
  }
  const obj = data as Partial<JournalRegistry>;
  if (obj.schemaVersion !== 1) {
    throw new Error(`Unsupported journal registry schemaVersion: ${String(obj.schemaVersion)}`);
  }
  if (typeof obj.revision !== 'string' || !obj.revision.trim()) {
    throw new Error('Invalid journal registry: missing revision.');
  }
  if (!Array.isArray(obj.profiles) || obj.profiles.length === 0) {
    throw new Error('Invalid journal registry: missing profiles array.');
  }
  const seen = new Set<string>();
  for (const prof of obj.profiles) {
    if (!prof || typeof prof !== 'object' || typeof prof.id !== 'string' || !prof.id) {
      throw new Error('Invalid journal profile entry.');
    }
    if (seen.has(prof.id)) {
      throw new Error(`Duplicate journal profile id: ${prof.id}`);
    }
    seen.add(prof.id);
    if (!prof.rules || !prof.rules.deliveryPolicy) {
      throw new Error(`Journal profile "${prof.id}" missing deliveryPolicy.`);
    }
    if (!Array.isArray(prof.sources)) {
      throw new Error(`Journal profile "${prof.id}" missing sources array.`);
    }
    for (const src of prof.sources) {
      if (!src.id || !src.url || !src.checked) {
        throw new Error(`Journal profile "${prof.id}" has incomplete source entry.`);
      }
    }
  }
  return obj as JournalRegistry;
}

export const JOURNAL_REGISTRY: JournalRegistry = validateJournalRegistry(rawRegistry);

const PROFILE_BY_ID = new Map<JournalProfileId, JournalProfileSpec>(
  JOURNAL_REGISTRY.profiles.map((p) => [p.id, p])
);

export function listJournalProfiles(): readonly JournalProfileSpec[] {
  return JOURNAL_REGISTRY.profiles;
}

export function getJournalProfile(id?: JournalProfileId | null): JournalProfileSpec {
  return PROFILE_BY_ID.get(id ?? 'generic') ?? PROFILE_BY_ID.get('generic')!;
}

export interface JournalProfileDiffItem {
  readonly field: string;
  readonly savedValue: string;
  readonly latestValue: string;
}

/**
 * Compare a saved journal profile snapshot from a .vphy session against the current bundled registry
 * so authors can inspect differences before opting in to update rules.
 */
export function compareJournalProfileSpecs(
  saved: JournalProfileSpec,
  latest: JournalProfileSpec
): readonly JournalProfileDiffItem[] {
  const diffs: JournalProfileDiffItem[] = [];
  const check = (field: string, a: unknown, b: unknown) => {
    const sa = JSON.stringify(a ?? null);
    const sb = JSON.stringify(b ?? null);
    if (sa !== sb) {
      diffs.push({ field, savedValue: sa, latestValue: sb });
    }
  };
  check('widthPresetsMm', saved.rules.widthPresetsMm, latest.rules.widthPresetsMm);
  check('layoutSources', saved.rules.layoutSources, latest.rules.layoutSources);
  check('widthRangeMm', saved.rules.widthRangeMm, latest.rules.widthRangeMm);
  check('maxHeightMm', saved.rules.maxHeightMm, latest.rules.maxHeightMm);
  check('ordinaryTextPt', saved.rules.ordinaryTextPt, latest.rules.ordinaryTextPt);
  check('panelIdRule', saved.rules.panelIdRule, latest.rules.panelIdRule);
  check('strokePt', saved.rules.strokePt, latest.rules.strokePt);
  check('rasterPolicy', saved.rules.rasterPolicy, latest.rules.rasterPolicy);
  check('basenamePolicy', saved.rules.basenamePolicy, latest.rules.basenamePolicy);
  check('packagingDefault', saved.rules.packagingDefault, latest.rules.packagingDefault);
  check('maxFileSizeMb', saved.rules.maxFileSizeMb, latest.rules.maxFileSizeMb);
  check('captionMaxWords', saved.rules.captionMaxWords, latest.rules.captionMaxWords);
  check('deliveryPolicy', saved.rules.deliveryPolicy, latest.rules.deliveryPolicy);
  check('defaults', saved.defaults, latest.defaults);
  return diffs;
}
