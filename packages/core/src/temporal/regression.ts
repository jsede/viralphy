/**
 * Live Temporal molecular clock engine:
 * - Root-to-tip OLS regression (slope / substitution rate, R^2, signed r, tMRCA x-intercept, RMSE, z-residuals)
 * - Exact O(N) analytical 1-click best-fit root optimization across all branches (max R^2 or min RMSE)
 */

import type {
  PhyloTree,
  RootOptimizationObjective,
  RootOptimizationResult,
  TemporalPoint,
  TemporalResult,
} from '../types.js';
import { getPostorderIndices, getRootToTipDistances, rerootAtBranch, safeBranchLength } from '../tree/ops.js';

export function computeTemporalRegression(
  tree: PhyloTree,
  dateByTipName: Readonly<Record<string, number>>,
  outlierZThreshold = 2.2
): TemporalResult {
  const distances = getRootToTipDistances(tree);
  const datedNodes: Array<{ nodeIndex: number; tipName: string; date: number; dist: number }> = [];
  const missingDateTips: string[] = [];

  for (let i = 0; i < tree.tipIndices.length; i++) {
    const nodeIndex = tree.tipIndices[i]!;
    const tipName = tree.names[nodeIndex] ?? '';
    const date = dateByTipName[tipName];
    if (date !== undefined && Number.isFinite(date)) {
      datedNodes.push({ nodeIndex, tipName, date, dist: distances[nodeIndex]! });
    } else {
      missingDateTips.push(tipName);
    }
  }

  const m = datedNodes.length;
  if (m < 2) {
    return {
      points: datedNodes.map((p) => ({
        nodeIndex: p.nodeIndex,
        tipName: p.tipName,
        date: p.date,
        rootToTipDistance: p.dist,
        predictedDistance: p.dist,
        residual: 0,
        residualZ: 0,
        isOutlier: false,
      })),
      missingDateTips,
      slope: 0,
      intercept: 0,
      rSquared: 0,
      correlationR: 0,
      tmrca: Number.NaN,
      rmse: 0,
      meanDate: m === 1 ? datedNodes[0]!.date : Number.NaN,
      meanDistance: m === 1 ? datedNodes[0]!.dist : Number.NaN,
      validPointCount: m,
    };
  }

  let sumT = 0;
  let sumD = 0;
  for (let i = 0; i < m; i++) {
    sumT += datedNodes[i]!.date;
    sumD += datedNodes[i]!.dist;
  }
  const meanDate = sumT / m;
  const meanDistance = sumD / m;

  let stt = 0;
  let sdd = 0;
  let std = 0;
  for (let i = 0; i < m; i++) {
    const dt = datedNodes[i]!.date - meanDate;
    const dd = datedNodes[i]!.dist - meanDistance;
    stt += dt * dt;
    sdd += dd * dd;
    std += dt * dd;
  }

  const slope = stt > 1e-18 ? std / stt : 0;
  const intercept = meanDistance - slope * meanDate;
  const denom = Math.sqrt(stt * sdd);
  const correlationR = denom > 1e-18 ? Math.max(-1, Math.min(1, std / denom)) : 0;
  const rSquared = correlationR * correlationR;
  const tmrca = Math.abs(slope) > 1e-15 ? -intercept / slope : Number.NaN;

  let sse = 0;
  const residuals = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const pred = slope * datedNodes[i]!.date + intercept;
    const res = datedNodes[i]!.dist - pred;
    residuals[i] = res;
    sse += res * res;
  }
  const rmse = Math.sqrt(sse / m);

  // Robust outlier scoring: combine standard residual z-score with MAD-based modified z-score
  // so 3 extreme clock outliers don't inflate RMSE enough to mask themselves!
  const sortedRes = Array.from(residuals).sort((a, b) => a - b);
  const medianRes =
    m % 2 === 1 ? sortedRes[(m - 1) >> 1]! : 0.5 * (sortedRes[(m >> 1) - 1]! + sortedRes[m >> 1]!);
  const absDevs = sortedRes.map((r) => Math.abs(r - medianRes)).sort((a, b) => a - b);
  const mad =
    m % 2 === 1 ? absDevs[(m - 1) >> 1]! : 0.5 * (absDevs[(m >> 1) - 1]! + absDevs[m >> 1]!);
  const robustScale = mad > 1e-12 ? 1.4826 * mad : rmse;

  const points: TemporalPoint[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const p = datedNodes[i]!;
    const pred = slope * p.date + intercept;
    const res = residuals[i]!;
    const zStd = rmse > 1e-15 ? res / rmse : 0;
    const zRobust = robustScale > 1e-15 ? (res - medianRes) / robustScale : zStd;
    // Report standard z-score if well-behaved, or flag via either z-score >= threshold
    const effectiveZ = Math.abs(zRobust) > Math.abs(zStd) ? zRobust : zStd;
    points[i] = {
      nodeIndex: p.nodeIndex,
      tipName: p.tipName,
      date: p.date,
      rootToTipDistance: p.dist,
      predictedDistance: pred,
      residual: res,
      residualZ: effectiveZ,
      isOutlier: Math.abs(effectiveZ) >= outlierZThreshold,
    };
  }

  return {
    points,
    missingDateTips,
    slope,
    intercept,
    rSquared,
    correlationR,
    tmrca,
    rmse,
    meanDate,
    meanDistance,
    validPointCount: m,
  };
}

/**
 * Exact O(N) analytical Temporal Best-Fit Root Optimizer.
 * Evaluates every branch in the tree using rerooting moment DP and solves analytically for the
 * optimal split fraction x ∈ [0, L] along each branch, requiring positive evolutionary rate (slope > 0).
 */
export function optimizeBestFitRoot(
  tree: PhyloTree,
  dateByTipName: Readonly<Record<string, number>>,
  objective: RootOptimizationObjective = 'max-r2'
): RootOptimizationResult {
  const n = tree.nodeCount;
  const hasDate = new Uint8Array(n);
  const tipDate = new Float64Array(n);

  let m = 0;
  let sumT = 0;
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const idx = tree.tipIndices[i]!;
    const d = dateByTipName[tree.names[idx] ?? ''];
    if (d !== undefined && Number.isFinite(d)) {
      hasDate[idx] = 1;
      tipDate[idx] = d;
      sumT += d;
      m++;
    }
  }

  const initialReg = computeTemporalRegression(tree, dateByTipName);
  if (m < 3) {
    return {
      objective,
      bestEdgeChildIndex: tree.rootIndex,
      bestEdgeFraction: 0.5,
      tree,
      regression: initialReg,
      evaluatedBranches: 0,
    };
  }

  const meanT = sumT / m;
  const tau = new Float64Array(n);
  let stt = 0;
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const idx = tree.tipIndices[i]!;
    if (hasDate[idx]) {
      const t = tipDate[idx]! - meanT;
      tau[idx] = t;
      stt += t * t;
    }
  }
  if (stt <= 1e-18) {
    return {
      objective,
      bestEdgeChildIndex: tree.rootIndex,
      bestEdgeFraction: 0.5,
      tree,
      regression: initialReg,
      evaluatedBranches: 0,
    };
  }

  // Postorder pass: compute subtree dated tip count, sum of tau, and sum of subtree downward distances
  const post = getPostorderIndices(tree);
  const subCount = new Int32Array(n);
  const subTau = new Float64Array(n);
  const subDist = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const u = post[i]!;
    if (tree.isTip[u]) {
      if (hasDate[u]) {
        subCount[u] = 1;
        subTau[u] = tau[u]!;
        subDist[u] = 0;
      }
    } else {
      let cnt = 0;
      let st = 0;
      let sd = 0;
      for (let c = tree.firstChild[u]!; c !== -1; c = tree.nextSibling[c]!) {
        const cc = subCount[c]!;
        cnt += cc;
        st += subTau[c]!;
        sd += subDist[c]! + cc * safeBranchLength(tree, c);
      }
      subCount[u] = cnt;
      subTau[u] = st;
      subDist[u] = sd;
    }
  }

  // Initial root moments at tree.rootIndex
  const rootDists = getRootToTipDistances(tree);
  let rootD0 = 0;
  let rootC0 = 0;
  let rootQ0 = 0;
  for (let i = 0; i < tree.tipIndices.length; i++) {
    const idx = tree.tipIndices[i]!;
    if (hasDate[idx]) {
      const d = rootDists[idx]!;
      rootD0 += d;
      rootC0 += tau[idx]! * d;
      rootQ0 += d * d;
    }
  }

  let bestScore = -Infinity; // higher is better: signed r for 'max-r2', -SSE for 'min-rmse'
  let bestChild = -1;
  let bestFrac = 0.5;
  let evaluatedBranches = 0;

  // Preorder rerooting DP stack
  const stack: Array<{ node: number; d0: number; c0: number; q0: number }> = [
    { node: tree.rootIndex, d0: rootD0, c0: rootC0, q0: rootQ0 },
  ];

  while (stack.length > 0) {
    const { node: p, d0, c0, q0 } = stack.pop()!;

    for (let c = tree.firstChild[p]!; c !== -1; c = tree.nextSibling[c]!) {
      const L = safeBranchLength(tree, c);
      const mc = subCount[c]!;
      const stc = subTau[c]!;
      const sdc = subDist[c]!;

      const d1 = m - 2 * mc;
      const c1 = -2 * stc;
      const sumInsideA = sdc + mc * L;
      const q1 = d0 - 2 * sumInsideA;

      // Quadratic coefficients for S_dd(x) = aq * x^2 + bq * x + eq
      const aq = (4 * mc * (m - mc)) / m;
      const bq = 2 * q1 - (2 * d0 * d1) / m;
      const eq = q0 - (d0 * d0) / m;

      const evalAtX = (x: number): void => {
        const cx = c0 + c1 * x;
        const sdd = Math.max(0, aq * x * x + bq * x + eq);
        if (sdd <= 1e-24) return;
        const r = cx / Math.sqrt(stt * sdd);
        const sse = Math.max(0, sdd - (cx * cx) / stt);

        let score: number;
        if (objective === 'max-r2') {
          // Prefer positive evolutionary clock rate; among positive slopes maximize r (hence R^2)
          score = r;
        } else {
          // Minimize RMSE among positive slopes (penalize negative slopes strongly)
          score = cx > 0 ? -sse : -1e12 - sse;
        }

        if (score > bestScore) {
          bestScore = score;
          bestChild = c;
          bestFrac = L > 1e-15 ? Math.max(0, Math.min(1, x / L)) : 0.5;
        }
      };

      // Always evaluate endpoints and midpoint
      evalAtX(0);
      evalAtX(L);
      if (L > 1e-15) {
        evalAtX(0.5 * L);

        // Analytical stationary point for max-r2: (c0*bq - 2*c1*eq) / (c1*bq - 2*c0*aq)
        const rDenom = c1 * bq - 2 * c0 * aq;
        if (Math.abs(rDenom) > 1e-18) {
          const xStarR = (c0 * bq - 2 * c1 * eq) / rDenom;
          if (xStarR > 0 && xStarR < L) evalAtX(xStarR);
        }

        // Analytical stationary point for min-rmse: minimum of SSE(x) quadratic
        const sseA = aq - (c1 * c1) / stt;
        const sseB = bq - (2 * c0 * c1) / stt;
        if (sseA > 1e-18) {
          const xStarMse = -sseB / (2 * sseA);
          if (xStarMse > 0 && xStarMse < L) evalAtX(xStarMse);
        }
      }

      evaluatedBranches++;

      // Advance moments from p -> c (x = L)
      const nextD0 = d0 + d1 * L;
      const nextC0 = c0 + c1 * L;
      const nextQ0 = q0 + 2 * q1 * L + m * L * L;
      stack.push({ node: c, d0: nextD0, c0: nextC0, q0: nextQ0 });
    }
  }

  if (bestChild === -1) {
    return {
      objective,
      bestEdgeChildIndex: tree.rootIndex,
      bestEdgeFraction: 0.5,
      tree,
      regression: initialReg,
      evaluatedBranches,
    };
  }

  const rerooted = rerootAtBranch(tree, bestChild, bestFrac);
  const regression = computeTemporalRegression(rerooted, dateByTipName);

  return {
    objective,
    bestEdgeChildIndex: bestChild,
    bestEdgeFraction: bestFrac,
    tree: rerooted,
    regression,
    evaluatedBranches,
  };
}
