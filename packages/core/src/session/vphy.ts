/**
 * Portable .vphy session JSON serialization and validation.
 */

import type { VphyEmbeddedData, VphySession, VphyViewState } from '../types.js';

export function createVphySession(
  name: string,
  viewState: VphyViewState,
  embeddedData?: VphyEmbeddedData
): VphySession {
  return {
    schemaVersion: '1.0.0',
    createdAt: new Date().toISOString(),
    name,
    viewState,
    embeddedData,
  };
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
  const obj = parsed as Partial<VphySession>;
  if (obj.schemaVersion !== '1.0.0') {
    throw new Error(`Unsupported .vphy schemaVersion: ${String(obj.schemaVersion)}`);
  }
  if (!obj.viewState || typeof obj.viewState !== 'object') {
    throw new Error('Invalid .vphy file: missing viewState.');
  }
  return obj as VphySession;
}
