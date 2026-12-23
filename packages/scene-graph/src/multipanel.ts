/**
 * Linked Overview + Magnified Inset Multi-Panel Composer, Separate Panel Builder,
 * and One-Click Full Supplementary Atlas Companion for @viralphy/scene-graph.
 *
 * Guarantees:
 * - Strict immutable tipId visual identity across Panel A and Panel B
 * - Honest handling of scattered (paraphyletic/polyphyletic) focal sets: NEVER drops intervening tips
 * - Independent scale bars whenever Panel A and Panel B branch magnifications differ
 * - Single deduplicated legend for composite figures; independent keys for separate-panel exports
 * - Exact Canvas 2D / SVG 1.1 / PDFKit / LZW TIFF parity via the frozen SceneGraph IR
 */

import {
  analyzeFocalTipSelection,
  extractSubtree,
  findNodeByDescendantTipIds,
  getDescendantTipIds,
  getSubtreeTipCounts,
  type BranchMutation,
  type MultiPanelConfig,
  type ParsimonyResult,
  type PhyloTree,
} from '@viralphy/core';
import { buildAnnularSectorPathD } from './arcs.js';
import { getEditorialPalette } from './palettes.js';
import { computeFitFeasibility } from './preflight.js';
import {
  MM_TO_PT,
  PT_TO_MM,
  SCENE_LAYER_NAMES,
  type BBox,
  type LayoutInput,
  type MultiPanelSceneMeta,
  type SceneGraph,
  type SceneLayer,
  type SceneLayerName,
  type SceneNode,
  type TipRowCoordinate,
  type TrackRowGeometry,
} from './types.js';

export const PANEL_B_NODE_OFFSET = 1_000_000;

export interface LegendOnlyOutput {
  readonly legendNodes: readonly SceneNode[];
  readonly legendHeightPt: number;
  readonly visibleLegendTexts: readonly string[];
  readonly legendOverflow: SceneGraph['legendOverflow'];
  readonly hasMissingRenderedValues: boolean;
}

export type SinglePanelBuilderFn = (input: LayoutInput) => SceneGraph;
export type LegendOnlyBuilderFn = (input: LayoutInput) => LegendOnlyOutput;
export type TelemetryComputerFn = (
  layers: readonly SceneLayer[],
  widthPt: number,
  heightPt: number
) => {
  readonly textRoleSizes: SceneGraph['textRoleSizes'];
  readonly strokeClassWidths: SceneGraph['strokeClassWidths'];
  readonly panelIdMetrics: SceneGraph['panelIdMetrics'];
  readonly allPanelIdMetrics: readonly NonNullable<SceneGraph['panelIdMetrics']>[];
  readonly inkBoundsPt: BBox;
};

export interface ResolvedInsetPlan {
  readonly panelBNodeIndex: number;
  readonly insetTree: PhyloTree;
  readonly insetCladeTipIds: readonly string[];
  readonly overviewHighlightTipIds: readonly string[];
  readonly isScatteredFocal: boolean;
  readonly panelBIsMonophyleticClade: boolean;
  readonly panelBContainsInterveningTips: boolean;
  readonly focalLabel: string | null;
  /** Preorder mapping from insetTree node index -> originating fullTree node index */
  readonly insetToFullNodeMap: Int32Array;
}

function collectPreorderIndices(tree: PhyloTree, startNode: number): Int32Array {
  const out: number[] = [];
  const stack: number[] = [startNode];
  while (stack.length > 0) {
    const u = stack.pop()!;
    out.push(u);
    const children: number[] = [];
    for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
      children.push(c);
    }
    for (let k = children.length - 1; k >= 0; k--) {
      stack.push(children[k]!);
    }
  }
  return new Int32Array(out);
}

/**
 * Pick a sensible default focal clade when the user activates Overview + Inset without
 * explicitly picking a clade first: prefers metadata `group=focal` or a prominent mid-sized clade.
 */
export function pickDefaultInsetClade(
  tree: PhyloTree,
  input: Pick<LayoutInput, 'metadata' | 'spotlight' | 'spotlightTipIds' | 'focalTipIds'>
): { readonly tipIds: readonly string[]; readonly label: string | null } {
  // 1. Active metadata spotlight
  if (
    input.spotlight?.mode === 'metadata' &&
    input.spotlight.column &&
    input.spotlight.values &&
    input.spotlight.values.length > 0 &&
    input.metadata
  ) {
    const col = input.spotlight.column;
    const valSet = new Set(input.spotlight.values);
    const matched: string[] = [];
    for (let i = 0; i < tree.tipIndices.length; i++) {
      const nm = tree.names[tree.tipIndices[i]!] ?? '';
      const rv = input.metadata.rowsByTipName[nm]?.[col];
      if (rv !== null && rv !== undefined && valSet.has(String(rv).trim())) {
        matched.push(nm);
      }
    }
    if (matched.length >= 2) {
      return { tipIds: matched.sort(), label: input.spotlight.values.join(', ') };
    }
  }

  // 2. Active pinned/selection spotlight
  const selIds = input.spotlightTipIds ?? input.focalTipIds;
  if (selIds && selIds.size >= 2) {
    const matched: string[] = [];
    for (const id of selIds) {
      if (id >= 0 && id < tree.nodeCount && tree.isTip[id]) {
        const nm = tree.names[id] ?? '';
        if (nm) matched.push(nm);
      }
    }
    if (matched.length >= 2) {
      return { tipIds: matched.sort(), label: 'Focal cluster' };
    }
  }

  // 3. Metadata `group` column with value `focal` (or similar focal tag)
  if (input.metadata) {
    const groupCol = input.metadata.columns.find((c) => /^group$/i.test(c.name));
    if (groupCol) {
      const focalTips: string[] = [];
      for (let i = 0; i < tree.tipIndices.length; i++) {
        const nm = tree.names[tree.tipIndices[i]!] ?? '';
        const rv = input.metadata.rowsByTipName[nm]?.[groupCol.name];
        if (rv !== null && rv !== undefined && /^focal$/i.test(String(rv).trim())) {
          focalTips.push(nm);
        }
      }
      if (focalTips.length >= 2 && focalTips.length < tree.tipCount) {
        return { tipIds: focalTips.sort(), label: 'Focal clade' };
      }
    }
  }

  // 4. Prominent mid-sized internal monophyletic clade (~18% of tree, bounded [3, 45])
  const counts = getSubtreeTipCounts(tree);
  const target = Math.max(3, Math.min(40, Math.round(tree.tipCount * 0.2)));
  let bestNode = -1;
  let bestScore = Infinity;
  for (let u = 0; u < tree.nodeCount; u++) {
    if (tree.isTip[u] || u === tree.rootIndex) continue;
    const c = counts[u]!;
    if (c < 2 || c >= tree.tipCount) continue;
    const dist = Math.abs(c - target);
    if (dist < bestScore) {
      bestScore = dist;
      bestNode = u;
    }
  }
  if (bestNode !== -1) {
    return { tipIds: getDescendantTipIds(tree, bestNode), label: null };
  }

  // Fallback: root (small 2-tip trees)
  return { tipIds: getDescendantTipIds(tree, tree.rootIndex), label: null };
}

/**
 * Resolve Panel B subtree and Panel A highlight membership honestly.
 * NEVER drops intervening tips to fabricate a fake monophyletic clade.
 */
export function resolveInsetSubtreePlan(
  tree: PhyloTree,
  config: MultiPanelConfig,
  input: Pick<LayoutInput, 'metadata' | 'spotlight' | 'spotlightTipIds' | 'focalTipIds'>
): ResolvedInsetPlan {
  const defaultPick =
    config.insetCladeTipIds.length < 2 && (!config.overviewHighlightTipIds || config.overviewHighlightTipIds.length < 2)
      ? pickDefaultInsetClade(tree, input)
      : null;

  const requestedInsetTips =
    config.insetCladeTipIds.length >= 2 ? config.insetCladeTipIds : (defaultPick?.tipIds ?? []);
  const requestedOverviewTips =
    config.overviewHighlightTipIds && config.overviewHighlightTipIds.length > 0
      ? config.overviewHighlightTipIds
      : requestedInsetTips;

  let focalLabel = config.focalLabel ?? defaultPick?.label ?? null;

  // Check if requestedInsetTips directly identifies an exact internal clade
  const exactInsetNode =
    requestedInsetTips.length >= 2 ? findNodeByDescendantTipIds(tree, requestedInsetTips) : null;

  let panelBNodeIndex: number;
  let isScatteredFocal = false;
  let panelBContainsInterveningTips = false;

  if (exactInsetNode !== null && !tree.isTip[exactInsetNode]) {
    panelBNodeIndex = exactInsetNode;
    const overviewAnalysis = analyzeFocalTipSelection(tree, requestedOverviewTips);
    isScatteredFocal = !overviewAnalysis.isMonophyletic;
  } else {
    // Analyze honestly — scattered selection NEVER drops intervening tips!
    const analysis = analyzeFocalTipSelection(
      tree,
      requestedInsetTips.length >= 2 ? requestedInsetTips : requestedOverviewTips
    );
    if (analysis.isMonophyletic && analysis.monophyleticNodeIndex !== null) {
      panelBNodeIndex = analysis.monophyleticNodeIndex;
      isScatteredFocal = false;
    } else if (analysis.recommendedInsetNodeIndex !== null && !tree.isTip[analysis.recommendedInsetNodeIndex]) {
      panelBNodeIndex = analysis.recommendedInsetNodeIndex;
      isScatteredFocal = true;
      const resolvedSet = new Set(analysis.resolvedTipNames);
      const chosenDesc = getDescendantTipIds(tree, panelBNodeIndex);
      panelBContainsInterveningTips = chosenDesc.some((t) => !resolvedSet.has(t));
    } else {
      const fallback = pickDefaultInsetClade(tree, input);
      const fbNode = findNodeByDescendantTipIds(tree, fallback.tipIds);
      panelBNodeIndex = fbNode !== null && !tree.isTip[fbNode] ? fbNode : tree.rootIndex;
      focalLabel = focalLabel ?? fallback.label;
    }
  }

  const insetTree =
    panelBNodeIndex === tree.rootIndex ? tree : extractSubtree(tree, panelBNodeIndex);
  const insetCladeTipIds = getDescendantTipIds(tree, panelBNodeIndex);
  const insetToFullNodeMap = collectPreorderIndices(tree, panelBNodeIndex);

  const validTreeNames = new Set<string>();
  for (let i = 0; i < tree.tipIndices.length; i++) {
    validTreeNames.add(tree.names[tree.tipIndices[i]!] ?? '');
  }
  const overviewSet = new Set<string>();
  for (const t of requestedOverviewTips) {
    if (validTreeNames.has(t)) overviewSet.add(t);
  }
  for (const t of insetCladeTipIds) {
    if (overviewSet.size === 0) overviewSet.add(t);
  }

  return {
    panelBNodeIndex,
    insetTree,
    insetCladeTipIds,
    overviewHighlightTipIds: Array.from(overviewSet).sort(),
    isScatteredFocal,
    panelBIsMonophyleticClade: true,
    panelBContainsInterveningTips,
    focalLabel,
    insetToFullNodeMap,
  };
}

function remapParsimonyToSubtree(
  fullParsimony: ParsimonyResult | null | undefined,
  insetTree: PhyloTree,
  insetToFullNodeMap: Int32Array
): ParsimonyResult | null {
  if (!fullParsimony) return null;
  const branchMutations: Record<number, readonly BranchMutation[]> = {};
  let totalMutations = 0;
  let homoplasicMutationCount = 0;
  for (let v = 0; v < insetTree.nodeCount; v++) {
    if (v === insetTree.rootIndex) continue;
    const orig = insetToFullNodeMap[v];
    if (orig === undefined) continue;
    const muts = fullParsimony.branchMutations[orig];
    if (muts && muts.length > 0) {
      branchMutations[v] = muts;
      totalMutations += muts.length;
      for (const m of muts) {
        if (m.isHomoplasy) homoplasicMutationCount++;
      }
    }
  }
  return {
    branchMutations,
    siteStats: fullParsimony.siteStats,
    totalMutations,
    homoplasicMutationCount,
    mappedTipCount: Math.min(insetTree.tipCount, fullParsimony.mappedTipCount),
    variableSites: fullParsimony.variableSites,
    rootVariableStates: fullParsimony.rootVariableStates,
  };
}

function resolvePanelLetters(
  style: MultiPanelConfig['panelLetterStyle'],
  journalPref?: 'lowercase' | 'uppercase' | null
): readonly [string, string] {
  const effective = style === 'auto' ? (journalPref ?? 'uppercase') : style;
  return effective === 'lowercase' ? ['a', 'b'] : ['A', 'B'];
}

function translateSvgPathD(d: string, dx: number, dy: number): string {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return d;
  // Translate absolute SVG path commands (M, L, C, Q, A, H, V, Z) generated by viralphy scene-graph
  const tokens = d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return d;
  const out: string[] = [];
  let cmd = '';
  let i = 0;
  const fmt = (n: number) => Number(n.toFixed(3)).toString();
  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (/^[A-Za-z]$/.test(tok)) {
      cmd = tok;
      out.push(cmd);
      i++;
      continue;
    }
    switch (cmd) {
      case 'M':
      case 'L':
      case 'T': {
        const x = Number(tokens[i]!);
        const y = Number(tokens[i + 1]!);
        out.push(fmt(x + dx), fmt(y + dy));
        i += 2;
        break;
      }
      case 'H': {
        out.push(fmt(Number(tokens[i]!) + dx));
        i += 1;
        break;
      }
      case 'V': {
        out.push(fmt(Number(tokens[i]!) + dy));
        i += 1;
        break;
      }
      case 'Q':
      case 'S': {
        out.push(
          fmt(Number(tokens[i]!) + dx),
          fmt(Number(tokens[i + 1]!) + dy),
          fmt(Number(tokens[i + 2]!) + dx),
          fmt(Number(tokens[i + 3]!) + dy)
        );
        i += 4;
        break;
      }
      case 'C': {
        out.push(
          fmt(Number(tokens[i]!) + dx),
          fmt(Number(tokens[i + 1]!) + dy),
          fmt(Number(tokens[i + 2]!) + dx),
          fmt(Number(tokens[i + 3]!) + dy),
          fmt(Number(tokens[i + 4]!) + dx),
          fmt(Number(tokens[i + 5]!) + dy)
        );
        i += 6;
        break;
      }
      case 'A': {
        // rx ry x-axis-rotation large-arc-flag sweep-flag x y
        out.push(
          tokens[i]!,
          tokens[i + 1]!,
          tokens[i + 2]!,
          tokens[i + 3]!,
          tokens[i + 4]!,
          fmt(Number(tokens[i + 5]!) + dx),
          fmt(Number(tokens[i + 6]!) + dy)
        );
        i += 7;
        break;
      }
      default: {
        out.push(tok);
        i += 1;
        break;
      }
    }
  }
  return out.join(' ');
}

function translateBBox(b: BBox, dx: number, dy: number): BBox {
  return {
    minX: b.minX + dx,
    minY: b.minY + dy,
    maxX: b.maxX + dx,
    maxY: b.maxY + dy,
  };
}

function translateSceneNode(
  node: SceneNode,
  dx: number,
  dy: number,
  idPrefix: string,
  panelId: 'A' | 'B',
  nodeIndexOffset: number
): SceneNode {
  const meta = node.meta
    ? {
        ...node.meta,
        panelId,
        ...(node.meta.nodeIndex !== undefined ? { nodeIndex: node.meta.nodeIndex + nodeIndexOffset } : {}),
      }
    : { panelId };
  const id = `${idPrefix}${node.id}`;
  const bbox = translateBBox(node.bbox, dx, dy);

  switch (node.kind) {
    case 'line':
      return {
        ...node,
        id,
        bbox,
        meta,
        x1: node.x1 + dx,
        y1: node.y1 + dy,
        x2: node.x2 + dx,
        y2: node.y2 + dy,
      };
    case 'rect':
      return {
        ...node,
        id,
        bbox,
        meta,
        x: node.x + dx,
        y: node.y + dy,
      };
    case 'circle':
      return {
        ...node,
        id,
        bbox,
        meta,
        cx: node.cx + dx,
        cy: node.cy + dy,
      };
    case 'path':
      return {
        ...node,
        id,
        bbox,
        meta,
        d: translateSvgPathD(node.d, dx, dy),
        cubicCurve: node.cubicCurve
          ? [
              node.cubicCurve[0] + dx,
              node.cubicCurve[1] + dy,
              node.cubicCurve[2] + dx,
              node.cubicCurve[3] + dy,
              node.cubicCurve[4] + dx,
              node.cubicCurve[5] + dy,
              node.cubicCurve[6] + dx,
              node.cubicCurve[7] + dy,
            ]
          : undefined,
        annularSector: node.annularSector
          ? {
              ...node.annularSector,
              cx: node.annularSector.cx + dx,
              cy: node.annularSector.cy + dy,
            }
          : undefined,
        circularArc: node.circularArc
          ? {
              ...node.circularArc,
              cx: node.circularArc.cx + dx,
              cy: node.circularArc.cy + dy,
            }
          : undefined,
      };
    case 'text':
      return {
        ...node,
        id,
        bbox,
        meta,
        x: node.x + dx,
        y: node.y + dy,
        xStart: node.xStart + dx,
      };
    case 'group':
      return {
        ...node,
        id,
        bbox,
        meta,
        clipRect: node.clipRect ? translateBBox(node.clipRect, dx, dy) : undefined,
        children: node.children.map((ch) =>
          translateSceneNode(ch, dx, dy, idPrefix, panelId, nodeIndexOffset)
        ),
      };
  }
}

function measureScaleBarPtPerUnit(scene: SceneGraph): number | null {
  if (!scene.scaleBarLengthValue || scene.scaleBarLengthValue <= 0) return null;
  const gridLayer = scene.layers.find((l) => l.name === 'grid-and-axes');
  if (!gridLayer) return null;
  for (const node of gridLayer.nodes) {
    if (node.kind === 'line' && node.meta?.role === 'scale-bar') {
      const lenPt = Math.hypot(node.x2 - node.x1, node.y2 - node.y1);
      if (lenPt > 0.5) return lenPt / scene.scaleBarLengthValue;
    }
  }
  return null;
}

interface RowSpan {
  readonly startIdx: number;
  readonly endIdx: number;
  readonly minY: number;
  readonly maxY: number;
  readonly rowH: number;
}

function findContiguousRowSpans(
  rows: readonly TipRowCoordinate[],
  targetTipNames: ReadonlySet<string>
): RowSpan[] {
  const spans: RowSpan[] = [];
  let start = -1;
  for (let i = 0; i < rows.length; i++) {
    const hit = targetTipNames.has(rows[i]!.tipName);
    if (hit && start === -1) {
      start = i;
    } else if (!hit && start !== -1) {
      spans.push(makeSpan(rows, start, i - 1));
      start = -1;
    }
  }
  if (start !== -1) {
    spans.push(makeSpan(rows, start, rows.length - 1));
  }
  return spans;
}

function makeSpan(rows: readonly TipRowCoordinate[], s: number, e: number): RowSpan {
  let minY = Infinity;
  let maxY = -Infinity;
  let rowH = 4;
  for (let i = s; i <= e; i++) {
    const r = rows[i]!;
    if (r.y < minY) minY = r.y;
    if (r.y > maxY) maxY = r.y;
    rowH = r.rowHeight;
  }
  return { startIdx: s, endIdx: e, minY, maxY, rowH };
}

function unionBBox(a: BBox | null, b: BBox | null): BBox | null {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/**
 * Emit focal highlight box(es) + optional callout connectors onto layerMap for Panel A.
 */
function appendPanelAFocalHighlightOverlay(params: {
  panelAScene: SceneGraph;
  panelABox: BBox;
  panelBBox: BBox | null;
  panelBScene: SceneGraph | null;
  orientation: 'side-by-side' | 'stacked';
  plan: ResolvedInsetPlan;
  accentColor: string;
  layerMap: Record<SceneLayerName, SceneNode[]>;
}): { readonly highlightRegionCount: number } {
  const { panelAScene, panelABox, panelBBox, panelBScene, orientation, plan, accentColor, layerMap } =
    params;
  const insetSet = new Set(plan.insetCladeTipIds);
  const overviewSet = new Set(plan.overviewHighlightTipIds);
  const dx = panelABox.minX;
  const dy = panelABox.minY;

  if (panelAScene.layoutMode === 'circular') {
    const matchingRows = panelAScene.tipRows.filter(
      (r) => insetSet.has(r.tipName) && r.angleRad !== undefined
    );
    if (matchingRows.length === 0) return { highlightRegionCount: 0 };
    const cx = dx + 0.5 * (panelAScene.regions.tree.minX + panelAScene.regions.tree.maxX);
    const cy = dy + 0.5 * (panelAScene.regions.tree.minY + panelAScene.regions.tree.maxY);
    const radius = Math.max(
      12,
      0.5 * Math.min(panelAScene.regions.tree.maxX - panelAScene.regions.tree.minX, panelAScene.regions.tree.maxY - panelAScene.regions.tree.minY)
    );
    const angles = matchingRows.map((r) => r.angleRad!).sort((a, b) => a - b);
    const padAng = Math.min(0.08, Math.PI / Math.max(12, panelAScene.tipRows.length));
    const startA = angles[0]! - padAng;
    const endA = angles[angles.length - 1]! + padAng;
    const innerR = Math.max(3, radius * 0.18);
    const outerR = radius + 2;
    const sectorSpec = { cx, cy, innerR, outerR, startAngle: startA, endAngle: endA };
    const dPath = buildAnnularSectorPathD(sectorSpec);
    const wedgeBBox: BBox = {
      minX: cx - outerR,
      minY: cy - outerR,
      maxX: cx + outerR,
      maxY: cy + outerR,
    };
    layerMap.background.push({
      kind: 'path',
      id: 'panelA-inset-highlight-wedge',
      d: dPath,
      annularSector: sectorSpec,
      fill: accentColor,
      opacity: 0.13,
      bbox: wedgeBBox,
      meta: { role: 'inset-highlight', panelId: 'A' },
    });
    layerMap['grid-and-axes'].push({
      kind: 'path',
      id: 'panelA-inset-highlight-wedge-stroke',
      d: dPath,
      annularSector: { cx, cy, innerR, outerR, startAngle: startA, endAngle: endA },
      stroke: accentColor,
      strokeWidth: 0.65,
      opacity: 0.85,
      bbox: wedgeBBox,
      meta: { role: 'inset-highlight', panelId: 'A' },
    });

    // Subtle connector line from wedge midpoint to Panel B
    if (panelBBox) {
      const midA = 0.5 * (startA + endA);
      const sx = cx + outerR * Math.cos(midA);
      const sy = cy + outerR * Math.sin(midA);
      const tx = orientation === 'side-by-side' ? panelBBox.minX + 1 : 0.5 * (panelBBox.minX + panelBBox.maxX);
      const ty = orientation === 'side-by-side' ? 0.5 * (panelBBox.minY + panelBBox.maxY) : panelBBox.minY + 1;
      layerMap['grid-and-axes'].push({
        kind: 'line',
        id: 'panelA-inset-connector-mid',
        x1: sx,
        y1: sy,
        x2: tx,
        y2: ty,
        stroke: accentColor,
        strokeWidth: 0.55,
        dash: [2.5, 2],
        opacity: 0.55,
        bbox: {
          minX: Math.min(sx, tx),
          minY: Math.min(sy, ty),
          maxX: Math.max(sx, tx),
          maxY: Math.max(sy, ty),
        },
        meta: { role: 'inset-connector', panelId: 'A' },
      });
    }
    return { highlightRegionCount: 1 };
  }

  // Rectangular / Time-Scaled / Cladogram Panel A
  const primarySpans = findContiguousRowSpans(panelAScene.tipRows, insetSet);
  const allHighlightSpans = plan.isScatteredFocal
    ? findContiguousRowSpans(panelAScene.tipRows, overviewSet)
    : primarySpans;

  const boxLeft = dx + panelAScene.regions.tree.minX - 1;
  const boxRight = Math.min(panelABox.maxX - 2, dx + panelAScene.regions.tree.maxX + 3);
  const clampMinY = panelABox.minY + 2;
  const clampMaxY = panelABox.maxY - 2;

  // Draw secondary highlight boxes for scattered focal lineages outside Panel B's zoomed clade
  if (plan.isScatteredFocal) {
    for (let i = 0; i < allHighlightSpans.length; i++) {
      const sp = allHighlightSpans[i]!;
      const y0 = Math.max(clampMinY, dy + sp.minY - Math.max(1.2, sp.rowH * 0.45));
      const y1 = Math.min(clampMaxY, dy + sp.maxY + Math.max(1.2, sp.rowH * 0.45));
      const h = Math.max(2, y1 - y0);
      layerMap.background.push({
        kind: 'rect',
        id: `panelA-scattered-focal-wash-${i}`,
        x: boxLeft,
        y: y0,
        width: Math.max(4, boxRight - boxLeft),
        height: h,
        rx: 1.5,
        fill: accentColor,
        opacity: 0.08,
        bbox: { minX: boxLeft, minY: y0, maxX: boxRight, maxY: y0 + h },
        meta: { role: 'inset-highlight', panelId: 'A' },
      });
    }
  }

  // Primary zoomed clade highlight box + connector guides to Panel B
  if (primarySpans.length > 0) {
    const minYRaw = Math.min(...primarySpans.map((s) => s.minY));
    const maxYRaw = Math.max(...primarySpans.map((s) => s.maxY));
    const padY = Math.max(1.6, primarySpans[0]!.rowH * 0.5);
    const by0 = Math.max(clampMinY, dy + minYRaw - padY);
    const by1 = Math.min(clampMaxY, dy + maxYRaw + padY);
    const bh = Math.max(3, by1 - by0);
    const bw = Math.max(6, boxRight - boxLeft);
    const boxBBox: BBox = { minX: boxLeft, minY: by0, maxX: boxLeft + bw, maxY: by0 + bh };

    layerMap.background.push({
      kind: 'rect',
      id: 'panelA-inset-highlight-fill',
      x: boxLeft,
      y: by0,
      width: bw,
      height: bh,
      rx: 1.8,
      fill: accentColor,
      opacity: 0.11,
      bbox: boxBBox,
      meta: { role: 'inset-highlight', panelId: 'A' },
    });
    layerMap['grid-and-axes'].push({
      kind: 'rect',
      id: 'panelA-inset-highlight-border',
      x: boxLeft,
      y: by0,
      width: bw,
      height: bh,
      rx: 1.8,
      stroke: accentColor,
      strokeWidth: 0.65,
      opacity: 0.82,
      bbox: boxBBox,
      meta: { role: 'inset-highlight', panelId: 'A' },
    });

    if (panelBBox && panelBScene) {
      const targetTopY = panelBBox.minY + panelBScene.regions.tree.minY;
      const targetBotY = panelBBox.minY + panelBScene.regions.tree.maxY;
      const targetLeftX = panelBBox.minX + 1.5;

      if (orientation === 'side-by-side') {
        const xStart = boxLeft + bw;
        layerMap['grid-and-axes'].push(
          {
            kind: 'line',
            id: 'panelA-inset-connector-top',
            x1: xStart,
            y1: by0,
            x2: targetLeftX,
            y2: targetTopY,
            stroke: accentColor,
            strokeWidth: 0.5,
            dash: [2.2, 1.8],
            opacity: 0.45,
            bbox: {
              minX: Math.min(xStart, targetLeftX),
              minY: Math.min(by0, targetTopY),
              maxX: Math.max(xStart, targetLeftX),
              maxY: Math.max(by0, targetTopY),
            },
            meta: { role: 'inset-connector', panelId: 'A' },
          },
          {
            kind: 'line',
            id: 'panelA-inset-connector-bottom',
            x1: xStart,
            y1: by0 + bh,
            x2: targetLeftX,
            y2: targetBotY,
            stroke: accentColor,
            strokeWidth: 0.5,
            dash: [2.2, 1.8],
            opacity: 0.45,
            bbox: {
              minX: Math.min(xStart, targetLeftX),
              minY: Math.min(by0 + bh, targetBotY),
              maxX: Math.max(xStart, targetLeftX),
              maxY: Math.max(by0 + bh, targetBotY),
            },
            meta: { role: 'inset-connector', panelId: 'A' },
          }
        );
      } else {
        // Stacked: connect bottom edge of highlight box to Panel B top-left/right tree bounds
        const yStart = by0 + bh;
        const yEnd = panelBBox.minY + 2;
        const xMidA = boxLeft + bw * 0.5;
        const xMidB = panelBBox.minX + (panelBScene.regions.tree.minX + panelBScene.regions.tree.maxX) * 0.5;
        layerMap['grid-and-axes'].push({
          kind: 'line',
          id: 'panelA-inset-connector-stacked',
          x1: xMidA,
          y1: yStart,
          x2: xMidB,
          y2: yEnd,
          stroke: accentColor,
          strokeWidth: 0.55,
          dash: [2.2, 1.8],
          opacity: 0.5,
          bbox: {
            minX: Math.min(xMidA, xMidB),
            minY: Math.min(yStart, yEnd),
            maxX: Math.max(xMidA, xMidB),
            maxY: Math.max(yStart, yEnd),
          },
          meta: { role: 'inset-connector', panelId: 'A' },
        });
      }
    }
  }

  return { highlightRegionCount: Math.max(1, allHighlightSpans.length) };
}

/**
 * Build a unified composite Overview (Panel A) + Magnified Inset (Panel B) SceneGraph
 * inside a single physical page box with one shared deduplicated bottom figure key.
 */
export function buildOverviewInsetCompositeScene(
  input: LayoutInput,
  buildSinglePanel: SinglePanelBuilderFn,
  buildLegendOnly: LegendOnlyBuilderFn,
  computeTelemetry: TelemetryComputerFn
): SceneGraph {
  const mp = input.multiPanel!;
  const widthMm = input.widthMm ?? 174;
  const heightMm = input.heightMm ?? 140;
  const widthPt = widthMm * MM_TO_PT;
  const heightPt = heightMm * MM_TO_PT;
  const palSpec = getEditorialPalette(input.palette ?? 'nature-editorial');

  const plan = resolveInsetSubtreePlan(input.tree, mp, input);
  const [panelALetter, panelBLetter] = resolvePanelLetters(
    mp.panelLetterStyle,
    input.journalPanelLetterStyle
  );
  const resolvedPanelFontPt = input.panelFontPtOverride ?? (panelALetter === 'a' ? 8 : 10);

  const outerMargin = Math.max(6, Math.min(10, widthPt * 0.018));
  const marginsPt = {
    top: outerMargin,
    right: outerMargin,
    bottom: outerMargin,
    left: outerMargin,
  };
  const contentBox: BBox = {
    minX: marginsPt.left,
    minY: marginsPt.top,
    maxX: widthPt - marginsPt.right,
    maxY: heightPt - marginsPt.bottom,
  };

  const panelBTracks = mp.insetShowTracks === false ? [] : (input.tracks ?? []);
  const panelBMutMode = mp.insetShowMutations === false ? 'off' : (input.branchMutationMode ?? 'off');
  const remappedParsimony = remapParsimonyToSubtree(
    input.parsimony,
    plan.insetTree,
    plan.insetToFullNodeMap
  );

  // 1. Compute ONE unified deduplicated legend across the full composite content width
  const legendOut =
    input.showLegends !== false
      ? buildLegendOnly({
          ...input,
          multiPanel: null,
          widthMm,
          heightMm,
          autoFitHeight: false,
          customMarginsPt: marginsPt,
          showLegends: true,
          tracks: panelBTracks,
          branchMutationMode: panelBMutMode,
          genomeTrackMode: 'off',
          showSnpTrack: false,
          showGenomeMap: false,
          showGenomeMutations: false,
          showRecombination: false,
          spotlight: null,
          panelLabel: null,
        })
      : {
          legendNodes: [],
          legendHeightPt: 0,
          visibleLegendTexts: [],
          legendOverflow: [],
          hasMissingRenderedValues: false,
        };

  const legendReserveH = legendOut.legendHeightPt > 0 ? legendOut.legendHeightPt + 6 : 0;
  const panelsMinX = contentBox.minX;
  const panelsMinY = contentBox.minY;
  const panelsMaxX = contentBox.maxX;
  const panelsMaxY = Math.max(panelsMinY + 60, contentBox.maxY - legendReserveH);
  const panelsW = panelsMaxX - panelsMinX;
  const panelsH = panelsMaxY - panelsMinY;

  const orientation = mp.orientation ?? 'side-by-side';
  const splitRatio = Math.max(0.25, Math.min(0.55, Number.isFinite(mp.splitRatio) ? mp.splitRatio : 0.38));
  const gutterPt = orientation === 'side-by-side' ? 12 : 10;

  let panelABox: BBox;
  let panelBBox: BBox;
  if (orientation === 'side-by-side') {
    const panelAW = Math.max(60, (panelsW - gutterPt) * splitRatio);
    const panelBW = Math.max(80, panelsW - gutterPt - panelAW);
    panelABox = { minX: panelsMinX, minY: panelsMinY, maxX: panelsMinX + panelAW, maxY: panelsMaxY };
    panelBBox = {
      minX: panelABox.maxX + gutterPt,
      minY: panelsMinY,
      maxX: panelABox.maxX + gutterPt + panelBW,
      maxY: panelsMaxY,
    };
  } else {
    const panelAH = Math.max(48, (panelsH - gutterPt) * splitRatio);
    const panelBH = Math.max(60, panelsH - gutterPt - panelAH);
    panelABox = { minX: panelsMinX, minY: panelsMinY, maxX: panelsMaxX, maxY: panelsMinY + panelAH };
    panelBBox = {
      minX: panelsMinX,
      minY: panelABox.maxY + gutterPt,
      maxX: panelsMaxX,
      maxY: panelABox.maxY + gutterPt + panelBH,
    };
  }

  const panelAW = panelABox.maxX - panelABox.minX;
  const panelAH = panelABox.maxY - panelABox.minY;
  const panelBW = panelBBox.maxX - panelBBox.minX;
  const panelBH = panelBBox.maxY - panelBBox.minY;

  // 2. Build Panel A (Compact Full-Tree Overview)
  const panelAScene = buildSinglePanel({
    ...input,
    multiPanel: null,
    widthMm: panelAW * PT_TO_MM,
    heightMm: panelAH * PT_TO_MM,
    autoFitHeight: false,
    customMarginsPt: { top: 1, right: 4, bottom: 1, left: 1 },
    panelLabel: panelALetter,
    panelFontPtOverride: resolvedPanelFontPt,
    showLegends: false,
    spotlight: null,
    spotlightTipIds: undefined,
    tipLabelMode: 'off',
    showTipLabels: false,
    tracks: [],
    branchMutationMode: 'off',
    genomeTrackMode: 'off',
    showSnpTrack: false,
    showGenomeMap: false,
    showGenomeMutations: false,
    showRecombination: false,
    showScaleBar: input.showScaleBar ?? true,
  });

  // 3. Build Panel B (Magnified Focal Inset)
  const panelBLayoutMode = input.layoutMode === 'circular' ? 'rectangular' : input.layoutMode;
  const remappedPinnedMuts = new Set<number>();
  const remappedCustomLabels: Record<number, string> = {};
  if (input.pinnedMutationNodeIds && input.pinnedMutationNodeIds.size > 0) {
    for (let v = 0; v < plan.insetTree.nodeCount; v++) {
      const orig = plan.insetToFullNodeMap[v];
      if (orig !== undefined && input.pinnedMutationNodeIds.has(orig)) {
        remappedPinnedMuts.add(v);
      }
    }
  }
  if (input.customCladeLabels) {
    for (let v = 0; v < plan.insetTree.nodeCount; v++) {
      const orig = plan.insetToFullNodeMap[v];
      if (orig !== undefined && input.customCladeLabels[orig]) {
        remappedCustomLabels[v] = input.customCladeLabels[orig]!;
      }
    }
  }

  const panelBScene = buildSinglePanel({
    ...input,
    multiPanel: null,
    tree: plan.insetTree,
    parsimony: remappedParsimony,
    layoutMode: panelBLayoutMode,
    widthMm: panelBW * PT_TO_MM,
    heightMm: panelBH * PT_TO_MM,
    autoFitHeight: false,
    customMarginsPt: { top: 1, right: 1, bottom: 1, left: 3 },
    panelLabel: panelBLetter,
    panelFontPtOverride: resolvedPanelFontPt,
    showLegends: false,
    spotlight: null,
    spotlightTipIds: undefined,
    collapsedNodeIds: new Set<number>(),
    pinnedMutationNodeIds: remappedPinnedMuts,
    customCladeLabels: remappedCustomLabels,
    tipLabelMode: 'all',
    showTipLabels: true,
    tipAlignment: mp.insetTipAlignment ?? input.tipAlignment ?? 'aligned',
    tipFontPtOverride: mp.insetTipFontPt ?? input.tipFontPtOverride ?? null,
    tracks: panelBTracks,
    branchMutationMode: panelBMutMode,
    genomeTrackMode: 'off',
    showSnpTrack: false,
    showGenomeMap: false,
    showGenomeMutations: false,
    showRecombination: false,
    showScaleBar: input.showScaleBar ?? true,
  });

  // 4. Merge translated layers into a single unified SceneGraph
  const layerMap: Record<SceneLayerName, SceneNode[]> = {
    background: [
      {
        kind: 'rect',
        id: 'page-background',
        x: 0,
        y: 0,
        width: widthPt,
        height: heightPt,
        fill: '#FFFFFF',
        bbox: { minX: 0, minY: 0, maxX: widthPt, maxY: heightPt },
        meta: { role: 'background' },
      },
    ],
    'grid-and-axes': [],
    'hpd-bars': [],
    branches: [],
    'node-supports': [],
    'tip-labels': [],
    'metadata-tracks': [],
    'snp-highlighter': [],
    'genome-map': [],
    legends: [],
  };

  for (const layer of panelAScene.layers) {
    for (const node of layer.nodes) {
      if (node.id === 'page-background') continue;
      layerMap[layer.name].push(
        translateSceneNode(node, panelABox.minX, panelABox.minY, 'panelA-', 'A', 0)
      );
    }
  }
  for (const layer of panelBScene.layers) {
    for (const node of layer.nodes) {
      if (node.id === 'page-background') continue;
      layerMap[layer.name].push(
        translateSceneNode(node, panelBBox.minX, panelBBox.minY, 'panelB-', 'B', PANEL_B_NODE_OFFSET)
      );
    }
  }

  // Overlay crisp translucent focal highlight box(es) + connector guide(s) linking Panel A -> Panel B
  const { highlightRegionCount } = appendPanelAFocalHighlightOverlay({
    panelAScene,
    panelABox,
    panelBBox,
    panelBScene,
    orientation,
    plan,
    accentColor: palSpec.accent,
    layerMap,
  });

  // Emit single deduplicated bottom legend cleanly below panelsMaxY
  const legendBox: BBox | null =
    legendOut.legendHeightPt > 0
      ? {
          minX: contentBox.minX,
          minY: contentBox.maxY - legendOut.legendHeightPt,
          maxX: contentBox.maxX,
          maxY: contentBox.maxY,
        }
      : null;
  if (legendBox) {
    layerMap.legends.push(...legendOut.legendNodes);
  }

  // Combine translated tipRows & trackRows (Panel B offset by PANEL_B_NODE_OFFSET so nodeIndex stays 100% unique)
  const tipRows: TipRowCoordinate[] = [
    ...panelAScene.tipRows.map((r) => ({
      ...r,
      x: r.x + panelABox.minX,
      y: r.y + panelABox.minY,
      yTop: r.yTop !== undefined ? r.yTop + panelABox.minY : undefined,
      yBottom: r.yBottom !== undefined ? r.yBottom + panelABox.minY : undefined,
    })),
    ...panelBScene.tipRows.map((r) => ({
      ...r,
      nodeIndex: r.nodeIndex + PANEL_B_NODE_OFFSET,
      x: r.x + panelBBox.minX,
      y: r.y + panelBBox.minY,
      yTop: r.yTop !== undefined ? r.yTop + panelBBox.minY : undefined,
      yBottom: r.yBottom !== undefined ? r.yBottom + panelBBox.minY : undefined,
    })),
  ];

  const trackRows: TrackRowGeometry[] = [
    ...panelAScene.trackRows.map((r) => ({
      ...r,
      x: r.x + panelABox.minX,
      y: r.y + panelABox.minY,
      centerY: r.centerY + panelABox.minY,
    })),
    ...panelBScene.trackRows.map((r) => ({
      ...r,
      nodeIndex: r.nodeIndex + PANEL_B_NODE_OFFSET,
      x: r.x + panelBBox.minX,
      y: r.y + panelBBox.minY,
      centerY: r.centerY + panelBBox.minY,
    })),
  ];

  const layers: SceneLayer[] = SCENE_LAYER_NAMES.map((name) => ({ name, nodes: layerMap[name] }));
  const primitiveCount = layers.reduce((acc, l) => acc + l.nodes.length, 0);
  const telemetry = computeTelemetry(layers, widthPt, heightPt);

  const scalePtPerUnitA = measureScaleBarPtPerUnit(panelAScene);
  const scalePtPerUnitB = measureScaleBarPtPerUnit(panelBScene);
  const hasIndependentScaleBars = Boolean(
    panelAScene.scaleBarLengthValue &&
      panelBScene.scaleBarLengthValue &&
      (Math.abs(panelAScene.scaleBarLengthValue - panelBScene.scaleBarLengthValue) > 1e-9 ||
        (scalePtPerUnitA !== null &&
          scalePtPerUnitB !== null &&
          Math.abs(scalePtPerUnitA - scalePtPerUnitB) / Math.max(scalePtPerUnitA, scalePtPerUnitB) > 0.05))
  );

  const multiPanelMeta: MultiPanelSceneMeta = {
    orientation,
    splitRatio,
    panelA: {
      label: panelALetter,
      boxPt: panelABox,
      tipCount: input.tree.tipCount,
      scaleBarLengthValue: panelAScene.scaleBarLengthValue,
      branchPtPerUnit: scalePtPerUnitA,
    },
    panelB: {
      label: panelBLetter,
      boxPt: panelBBox,
      tipCount: plan.insetTree.tipCount,
      scaleBarLengthValue: panelBScene.scaleBarLengthValue,
      branchPtPerUnit: scalePtPerUnitB,
      isMonophyleticClade: plan.panelBIsMonophyleticClade,
      containsInterveningTips: plan.panelBContainsInterveningTips,
      cladeTipIds: plan.insetCladeTipIds,
    },
    hasIndependentScaleBars,
    isScatteredFocal: plan.isScatteredFocal,
    overviewHighlightRegionCount: highlightRegionCount,
    focalLabel: plan.focalLabel,
  };

  // Fit feasibility evaluated against Panel B's magnified tips (since Panel A is an unlabeled overview)
  const panelBPlotH = Math.max(10, panelBScene.regions.tree.maxY - panelBScene.regions.tree.minY);
  const fitFeasibility = computeFitFeasibility({
    activeTipCount: plan.insetTree.tipCount,
    tipFontPt: panelBScene.effectiveTipFontPt,
    availableTreeHeightMm: panelBPlotH * PT_TO_MM,
    layoutMode: panelBScene.layoutMode,
    nonTreeVerticalChromeMm: Math.max(10, heightMm - panelBPlotH * PT_TO_MM),
  });

  const treeRegion = unionBBox(
    translateBBox(panelAScene.regions.tree, panelABox.minX, panelABox.minY),
    translateBBox(panelBScene.regions.tree, panelBBox.minX, panelBBox.minY)
  )!;
  const tipLabelsRegion = translateBBox(panelBScene.regions.tipLabels, panelBBox.minX, panelBBox.minY);
  const metadataRegion = panelBScene.regions.metadataTracks
    ? translateBBox(panelBScene.regions.metadataTracks, panelBBox.minX, panelBBox.minY)
    : null;

  return {
    version: '1.0.0',
    widthPt,
    heightPt,
    widthMm,
    heightMm,
    marginsPt,
    layoutMode: input.layoutMode,
    palette: panelBScene.palette,
    tipAlignment: panelBScene.tipAlignment,
    tipFontSize: panelBScene.tipFontSize,
    effectiveTipFontPt: panelBScene.effectiveTipFontPt,
    branchGeometry: panelBScene.branchGeometry,
    branchColorMode: panelBScene.branchColorMode,
    supportDisplayMode: panelBScene.supportDisplayMode,
    branchMutationMode: panelBScene.branchMutationMode,
    genomeTrackMode: 'off',
    circularRingCount: panelAScene.circularRingCount,
    spotlightActive: false,
    spotlightCount: plan.overviewHighlightTipIds.length,
    spotlightTrackLayout: input.spotlightTrackLayout ?? 'callout-cells',
    spotlightCallouts: [],
    fitFeasibility,
    insetSuggestion: null,
    multiPanel: multiPanelMeta,
    scaleBarLengthValue: panelBScene.scaleBarLengthValue ?? panelAScene.scaleBarLengthValue,
    hasMissingRenderedValues:
      panelAScene.hasMissingRenderedValues ||
      panelBScene.hasMissingRenderedValues ||
      legendOut.hasMissingRenderedValues,
    studyIsolateCount: Math.max(panelAScene.studyIsolateCount, panelBScene.studyIsolateCount),
    textRoleSizes: telemetry.textRoleSizes,
    strokeClassWidths: telemetry.strokeClassWidths,
    panelIdMetrics: telemetry.panelIdMetrics,
    allPanelIdMetrics: telemetry.allPanelIdMetrics,
    inkBoundsPt: telemetry.inkBoundsPt,
    effectiveBranchUnit: panelAScene.effectiveBranchUnit,
    effectiveSupportType: panelAScene.effectiveSupportType,
    effectiveSupportScale: panelAScene.effectiveSupportScale,
    journalPreset: input.journalPreset,
    resolvedTipLabelMode: panelBScene.resolvedTipLabelMode,
    effectiveBranchStrokePt: Math.min(
      panelAScene.effectiveBranchStrokePt,
      panelBScene.effectiveBranchStrokePt
    ),
    truncatedBranchCount: panelAScene.truncatedBranchCount + panelBScene.truncatedBranchCount,
    panelLabel: `${panelALetter}, ${panelBLetter}`,
    bracketSummary: panelBScene.bracketSummary ?? panelAScene.bracketSummary,
    cladeWashSummary: panelBScene.cladeWashSummary ?? panelAScene.cladeWashSummary,
    legendOverflow: legendOut.legendOverflow,
    layers,
    tipRows,
    trackRows,
    regions: {
      page: { minX: 0, minY: 0, maxX: widthPt, maxY: heightPt },
      content: contentBox,
      tree: treeRegion,
      tipLabels: tipLabelsRegion,
      brackets: panelBScene.regions.brackets
        ? translateBBox(panelBScene.regions.brackets, panelBBox.minX, panelBBox.minY)
        : null,
      metadataTracks: metadataRegion,
      snpHighlighter: null,
      genomeMap: null,
      legend: legendBox,
    },
    visibleTipLabelTexts: [...panelAScene.visibleTipLabelTexts, ...panelBScene.visibleTipLabelTexts],
    visibleCladeBracketTexts: [
      ...panelAScene.visibleCladeBracketTexts,
      ...panelBScene.visibleCladeBracketTexts,
    ],
    visibleAxisTexts: [...panelAScene.visibleAxisTexts, ...panelBScene.visibleAxisTexts],
    visibleTrackHeaderTexts: [
      ...panelAScene.visibleTrackHeaderTexts,
      ...panelBScene.visibleTrackHeaderTexts,
    ],
    visibleLegendTexts: [...legendOut.visibleLegendTexts],
    visibleMutationPillTexts: [
      ...panelAScene.visibleMutationPillTexts,
      ...panelBScene.visibleMutationPillTexts,
    ],
    visibleLollipopTexts: [],
    stats: {
      totalNodes: panelAScene.stats.totalNodes + panelBScene.stats.totalNodes,
      renderedTips: panelAScene.stats.renderedTips + panelBScene.stats.renderedTips,
      visibleTipLabels: panelAScene.stats.visibleTipLabels + panelBScene.stats.visibleTipLabels,
      totalFocalCandidates: plan.overviewHighlightTipIds.length,
      collapsedClades: panelAScene.stats.collapsedClades + panelBScene.stats.collapsedClades,
      primitiveCount,
      mutationPillCount: panelAScene.stats.mutationPillCount + panelBScene.stats.mutationPillCount,
      lollipopMutationCount: 0,
    },
  };
}

export interface SeparatePanelScenesResult {
  readonly panelA: SceneGraph;
  readonly panelB: SceneGraph;
  readonly panelALabel: string;
  readonly panelBLabel: string;
  readonly plan: ResolvedInsetPlan;
}

/**
 * Build independent tightly-sized Panel A and Panel B SceneGraphs (each with its own
 * per-panel figure key and exact 1:1 tipId visual identity) for Separate Panels (.zip) export.
 */
export function buildSeparatePanelScenes(
  input: LayoutInput,
  buildSinglePanel: SinglePanelBuilderFn
): SeparatePanelScenesResult {
  const mp: MultiPanelConfig = input.multiPanel ?? {
    mode: 'overview-inset',
    orientation: 'side-by-side',
    splitRatio: 0.38,
    panelLetterStyle: 'auto',
    insetCladeTipIds: [],
  };
  const plan = resolveInsetSubtreePlan(input.tree, mp, input);
  const [panelALetter, panelBLetter] = resolvePanelLetters(
    mp.panelLetterStyle,
    input.journalPanelLetterStyle
  );
  const resolvedPanelFontPt = input.panelFontPtOverride ?? (panelALetter === 'a' ? 8 : 10);
  const palSpec = getEditorialPalette(input.palette ?? 'nature-editorial');

  const fullW = input.widthMm ?? 170;
  const fullH = input.heightMm ?? 140;
  // Tightly sized standalone panels obeying journal min/max width bounds
  const panelAW = Math.max(85, Math.min(fullW, Math.round(fullW * 0.65)));
  const panelBW = fullW;

  const panelABase = buildSinglePanel({
    ...input,
    multiPanel: null,
    widthMm: panelAW,
    heightMm: fullH,
    autoFitHeight: false,
    panelLabel: panelALetter,
    panelFontPtOverride: resolvedPanelFontPt,
    showLegends: input.showLegends ?? true,
    spotlight: null,
    spotlightTipIds: undefined,
    tipLabelMode: 'off',
    showTipLabels: false,
    tracks: [],
    branchMutationMode: 'off',
    genomeTrackMode: 'off',
    showSnpTrack: false,
    showGenomeMap: false,
    showGenomeMutations: false,
    showRecombination: false,
    showScaleBar: input.showScaleBar ?? true,
  });

  // Add the focal highlight box cleanly onto standalone Panel A's layers
  const layerMapA: Record<SceneLayerName, SceneNode[]> = {
    background: [],
    'grid-and-axes': [],
    'hpd-bars': [],
    branches: [],
    'node-supports': [],
    'tip-labels': [],
    'metadata-tracks': [],
    'snp-highlighter': [],
    'genome-map': [],
    legends: [],
  };
  for (const l of panelABase.layers) {
    layerMapA[l.name].push(...l.nodes);
  }
  appendPanelAFocalHighlightOverlay({
    panelAScene: panelABase,
    panelABox: { minX: 0, minY: 0, maxX: panelABase.widthPt, maxY: panelABase.heightPt },
    panelBBox: null,
    panelBScene: null,
    orientation: mp.orientation,
    plan,
    accentColor: palSpec.accent,
    layerMap: layerMapA,
  });
  const panelA: SceneGraph = {
    ...panelABase,
    layers: SCENE_LAYER_NAMES.map((name) => ({ name, nodes: layerMapA[name] })),
  };

  const remappedParsimony = remapParsimonyToSubtree(
    input.parsimony,
    plan.insetTree,
    plan.insetToFullNodeMap
  );
  const panelB = buildSinglePanel({
    ...input,
    multiPanel: null,
    tree: plan.insetTree,
    parsimony: remappedParsimony,
    layoutMode: input.layoutMode === 'circular' ? 'rectangular' : input.layoutMode,
    widthMm: panelBW,
    heightMm: fullH,
    autoFitHeight: false,
    panelLabel: panelBLetter,
    panelFontPtOverride: resolvedPanelFontPt,
    showLegends: input.showLegends ?? true,
    spotlight: null,
    spotlightTipIds: undefined,
    collapsedNodeIds: new Set<number>(),
    tipLabelMode: 'all',
    showTipLabels: true,
    tipAlignment: mp.insetTipAlignment ?? input.tipAlignment ?? 'aligned',
    tipFontPtOverride: mp.insetTipFontPt ?? input.tipFontPtOverride ?? null,
    tracks: mp.insetShowTracks === false ? [] : (input.tracks ?? []),
    branchMutationMode: mp.insetShowMutations === false ? 'off' : (input.branchMutationMode ?? 'off'),
    genomeTrackMode: 'off',
    showSnpTrack: false,
    showGenomeMap: false,
    showGenomeMutations: false,
    showRecombination: false,
    showScaleBar: input.showScaleBar ?? true,
  });

  return {
    panelA,
    panelB,
    panelALabel: panelALetter,
    panelBLabel: panelBLetter,
    plan,
  };
}

/**
 * Build a one-click Full Supplementary Atlas companion SceneGraph showing 100% of tip names
 * at readable 5.5–6 pt with Auto-Fit Height, stable locked source colours, and complete key,
 * without mutating the active main-figure page dimensions or composition state.
 */
export function buildSupplementaryAtlasScene(
  input: LayoutInput,
  buildSinglePanel: SinglePanelBuilderFn
): SceneGraph {
  const atlasTipPt = input.tree.tipCount <= 120 ? 6.0 : 5.5;
  const atlasWidthMm = Math.max(174, input.widthMm ?? 174);
  const atlasLayoutMode = input.layoutMode === 'circular' ? 'rectangular' : input.layoutMode;

  return buildSinglePanel({
    ...input,
    multiPanel: null,
    layoutMode: atlasLayoutMode,
    journalPreset: 'custom',
    widthMm: atlasWidthMm,
    heightMm: Math.max(125, input.heightMm ?? 125),
    autoFitHeight: true,
    allowLargeAutoFit: true,
    collapsedNodeIds: new Set<number>(),
    spotlight: null,
    spotlightTipIds: undefined,
    tipLabelMode: 'all',
    showTipLabels: true,
    tipAlignment: 'aligned',
    tipFontPtOverride: atlasTipPt,
    keyFontPtOverride: Math.max(5.5, atlasTipPt),
    showLegends: true,
    expandLegendRows: true,
    showScaleBar: input.showScaleBar ?? true,
  });
}
