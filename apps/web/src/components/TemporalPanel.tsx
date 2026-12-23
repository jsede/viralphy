import React, { useMemo, useRef, useState } from 'react';
import { Activity, Info, Scissors, Sparkles, X } from 'lucide-react';
import { inferBranchUnit } from '@viralphy/core';
import { useWorkbenchStore } from '../store/workbenchStore.js';

export const TemporalPanel: React.FC = () => {
  const tree = useWorkbenchStore((s) => s.tree);
  const scene = useWorkbenchStore((s) => s.scene);
  const temporal = useWorkbenchStore((s) => s.temporal);
  const metadata = useWorkbenchStore((s) => s.metadata);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const scopedCounts = useWorkbenchStore((s) => s.scopedCounts);
  const busy = useWorkbenchStore((s) => s.busy);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const setHighlightedTips = useWorkbenchStore((s) => s.setHighlightedTips);
  const runBestFitRoot = useWorkbenchStore((s) => s.runBestFitRoot);
  const pruneTipNodes = useWorkbenchStore((s) => s.pruneTipNodes);
  const setDateColumn = useWorkbenchStore((s) => s.setDateColumn);

  const svgRef = useRef<SVGSVGElement>(null);
  const [brushBox, setBrushBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const isTimeScaledTree = useMemo(() => {
    if (!tree || !temporal || temporal.validPointCount < 2) return false;
    if (scene?.effectiveBranchUnit === 'years' || viewState.branchUnit === 'years') return true;
    return inferBranchUnit(tree, temporal).branchUnit === 'years';
  }, [tree, temporal, scene?.effectiveBranchUnit, viewState.branchUnit]);

  if (!viewState.showTemporalPanel) return null;

  const dateCandidates = metadata?.columns.filter((c) => c.kind === 'date' || c.name.toLowerCase().includes('date')) ?? [];
  const highlightedSet = new Set(viewState.highlightedTipIds);

  const W = 620;
  const H = 162;
  const padL = 52;
  const padR = 16;
  const padT = 12;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  let minT = 0;
  let maxT = 1;
  let minD = 0;
  let maxD = 1;
  if (temporal && temporal.points.length >= 2) {
    minT = Math.min(...temporal.points.map((p) => p.date));
    maxT = Math.max(...temporal.points.map((p) => p.date));
    minD = Math.min(0, ...temporal.points.map((p) => p.rootToTipDistance));
    maxD = Math.max(...temporal.points.map((p) => p.rootToTipDistance));
    if (maxT - minT < 1e-6) maxT = minT + 1;
    if (maxD - minD < 1e-6) maxD = minD + 1;
    const tPad = (maxT - minT) * 0.06;
    const dPad = (maxD - minD) * 0.08;
    minT -= tPad;
    maxT += tPad;
    maxD += dPad;
  }

  const mapX = (t: number) => padL + ((t - minT) / (maxT - minT)) * innerW;
  const mapY = (d: number) => padT + innerH - ((d - minD) / (maxD - minD)) * innerH;

  const toSvgCoords = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  };

  const handleBrushStart = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!temporal || temporal.points.length === 0) return;
    const pt = toSvgCoords(e);
    setBrushBox({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBrushMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!brushBox) return;
    const pt = toSvgCoords(e);
    setBrushBox((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null));
  };

  const handleBrushEnd = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!brushBox || !temporal) return;
    const minX = Math.min(brushBox.x0, brushBox.x1);
    const maxX = Math.max(brushBox.x0, brushBox.x1);
    const minY = Math.min(brushBox.y0, brushBox.y1);
    const maxY = Math.max(brushBox.y0, brushBox.y1);
    if (maxX - minX > 4 || maxY - minY > 4) {
      const selected: number[] = [];
      for (const p of temporal.points) {
        const px = mapX(p.date);
        const py = mapY(p.rootToTipDistance);
        if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
          selected.push(p.nodeIndex);
        }
      }
      setHighlightedTips(selected);
    } else {
      setHighlightedTips([]);
    }
    setBrushBox(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const outlierIds = temporal ? temporal.points.filter((p) => p.isOutlier).map((p) => p.nodeIndex) : [];
  const canPruneOutliers = Boolean(tree && outlierIds.length > 0 && tree.tipCount - outlierIds.length >= 2);

  return (
    <section
      className={`temporal-panel ${isTimeScaledTree ? 'has-notice' : ''}`}
      data-testid="temporal-panel"
      aria-label="Temporal Root-to-Tip Clock Regression"
    >
      <div className="panel-header">
        <div className="panel-header-title">
          <Activity size={13} color="#0072B2" />
          <span>Temporal Root-to-Tip Regression</span>
          <span style={{ fontWeight: 400, color: 'var(--ink-muted)', fontSize: 11 }}>
            Drag on scatter plot to brush &amp; highlight tips on tree
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {dateCandidates.length > 0 && (
            <select
              className="select-compact"
              style={{ height: 24, fontSize: 11 }}
              value={viewState.dateColumn ?? ''}
              onChange={(e) => void setDateColumn(e.target.value || null)}
              aria-label="Date column"
            >
              <option value="">Auto Date</option>
              {dateCandidates.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          {outlierIds.length > 0 && (
            <button
              data-testid="btn-select-outliers"
              className="btn btn-xs"
              onClick={() => setHighlightedTips(outlierIds)}
              title="Highlight all statistical clock-rate outliers on the tree"
            >
              Select Outliers ({outlierIds.length})
            </button>
          )}

          {canPruneOutliers && (
            <button
              data-testid="btn-prune-outliers"
              className="btn btn-xs btn-danger-subtle"
              disabled={busy}
              onClick={() =>
                void pruneTipNodes(
                  outlierIds,
                  `Prune ${outlierIds.length} clock outlier${outlierIds.length === 1 ? '' : 's'}`
                )
              }
              title="Drop clock-rate outlier tips and recalculate root-to-tip regression immediately (1-click Undo available)"
            >
              <Scissors size={11} /> Prune Outliers ({outlierIds.length})
            </button>
          )}

          <button
            id="btn-best-fit-r2"
            data-testid="btn-best-fit-r2"
            className="btn btn-xs btn-primary"
            onClick={() => void runBestFitRoot('max-r2')}
            disabled={!temporal || temporal.validPointCount < 3 || busy}
          >
            <Sparkles size={11} /> Best-Fit Root (Max R²)
          </button>

          <button
            id="btn-best-fit-rmse"
            data-testid="btn-best-fit-rmse"
            className="btn btn-xs"
            onClick={() => void runBestFitRoot('min-rmse')}
            disabled={!temporal || temporal.validPointCount < 3 || busy}
          >
            Min RMSE
          </button>

          <button
            className="btn btn-xs"
            onClick={() => updateViewState({ showTemporalPanel: false })}
            aria-label="Close Temporal panel"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {isTimeScaledTree && (
        <div className="temporal-notice" data-testid="temporal-timescaled-notice" role="status">
          <Info size={12} style={{ flexShrink: 0 }} />
          <span>
            Time-scaled tree detected (branch lengths appear to be in years; slope ~ 1.0 yr/yr). Load a genetic-distance ML tree to estimate substitution rate.
          </span>
        </div>
      )}

      <div className="temporal-body">
        {!temporal || temporal.validPointCount < 2 ? (
          <div style={{ padding: 16, color: 'var(--ink-muted)' }}>
            Fewer than 2 tips have parseable sampling dates (`YYYY-MM-DD`, `YYYY-MM`, `YYYY`, or decimal year) in labels or metadata.
          </div>
        ) : (
          <>
            <div className="temporal-chart-wrap">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${W} ${H}`}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'block',
                  userSelect: 'none',
                  cursor: 'crosshair',
                  fontFamily: 'Arial, "Liberation Sans", Helvetica, sans-serif',
                }}
                onPointerDown={handleBrushStart}
                onPointerMove={handleBrushMove}
                onPointerUp={handleBrushEnd}
              >
                <rect x={padL} y={padT} width={innerW} height={innerH} fill="#FFFFFF" stroke="#E2E8F0" />

                {/* Axes */}
                <line x1={padL} y1={padT + innerH} x2={padL + innerW} y2={padT + innerH} stroke="#64748B" strokeWidth={1} />
                <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="#64748B" strokeWidth={1} />

                {/* Axis labels */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac, i) => {
                  const tv = minT + frac * (maxT - minT);
                  const x = mapX(tv);
                  return (
                    <g key={`xt-${i}`}>
                      <line x1={x} y1={padT} x2={x} y2={padT + innerH} stroke="#F1F5F9" />
                      <text x={x} y={H - 8} textAnchor="middle" fontSize={10} fill="#475569">
                        {tv.toFixed(1)}
                      </text>
                    </g>
                  );
                })}
                {[0, 0.5, 1].map((frac, i) => {
                  const dv = minD + frac * (maxD - minD);
                  const y = mapY(dv);
                  return (
                    <g key={`yt-${i}`}>
                      <line x1={padL} y1={y} x2={padL + innerW} y2={y} stroke="#F1F5F9" />
                      <text x={padL - 5} y={y + 3.5} textAnchor="end" fontSize={10} fill="#475569">
                        {dv >= 1 ? dv.toFixed(2) : dv.toExponential(1)}
                      </text>
                    </g>
                  );
                })}

                {/* OLS regression line */}
                {(() => {
                  const y1 = temporal.slope * minT + temporal.intercept;
                  const y2 = temporal.slope * maxT + temporal.intercept;
                  return (
                    <line
                      x1={mapX(minT)}
                      y1={Math.max(padT, Math.min(padT + innerH, mapY(y1)))}
                      x2={mapX(maxT)}
                      y2={Math.max(padT, Math.min(padT + innerH, mapY(y2)))}
                      stroke="#0072B2"
                      strokeWidth={1.6}
                      strokeDasharray="4 2.5"
                    />
                  );
                })()}

                {/* Scatter points */}
                {temporal.points.map((p) => {
                  const isHi = highlightedSet.has(p.nodeIndex);
                  const fill = isHi ? '#E69F00' : p.isOutlier ? '#D55E00' : '#0072B2';
                  return (
                    <circle
                      key={p.nodeIndex}
                      cx={mapX(p.date)}
                      cy={mapY(p.rootToTipDistance)}
                      r={isHi ? 4.8 : p.isOutlier ? 4.2 : 3.1}
                      fill={fill}
                      fillOpacity={isHi ? 0.95 : 0.78}
                      stroke={isHi ? '#0F172A' : '#FFFFFF'}
                      strokeWidth={isHi ? 1.2 : 0.6}
                    >
                      <title>{`${p.tipName}\nDate: ${p.date.toFixed(3)}\nDistance: ${p.rootToTipDistance.toFixed(5)}\nResidual Z: ${p.residualZ.toFixed(2)}`}</title>
                    </circle>
                  );
                })}

                {/* Active brush rectangle */}
                {brushBox && (
                  <rect
                    x={Math.min(brushBox.x0, brushBox.x1)}
                    y={Math.min(brushBox.y0, brushBox.y1)}
                    width={Math.abs(brushBox.x1 - brushBox.x0)}
                    height={Math.abs(brushBox.y1 - brushBox.y0)}
                    fill="rgba(0, 114, 178, 0.14)"
                    stroke="#0072B2"
                    strokeDasharray="3 2"
                  />
                )}
              </svg>
            </div>

            <div className="temporal-stats">
              <div className="stat-grid">
                <div className="stat-cell">
                  <div className="stat-label">R² (Clock)</div>
                  <div className="stat-val" data-testid="temporal-r2">
                    {temporal.rSquared.toFixed(4)}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="stat-label">Rate (Slope)</div>
                  <div className="stat-val" data-testid="temporal-rate">
                    {Math.abs(temporal.slope) < 0.01 ? temporal.slope.toExponential(2) : temporal.slope.toFixed(4)}
                    <span className="stat-unit">{isTimeScaledTree ? 'yr/yr' : 'subs/site/yr'}</span>
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="stat-label">tMRCA</div>
                  <div className="stat-val">
                    {Number.isFinite(temporal.tmrca) ? temporal.tmrca.toFixed(2) : 'NA'}
                  </div>
                </div>
                <div className="stat-cell">
                  <div className="stat-label">RMSE</div>
                  <div className="stat-val">
                    {temporal.rmse < 0.01 ? temporal.rmse.toExponential(2) : temporal.rmse.toFixed(4)}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }} data-testid="temporal-dated-summary">
                Dated: <strong className="mono">{scopedCounts.active.datedTips}/{scopedCounts.active.totalTips}</strong> · Missing:{' '}
                <strong className="mono">{temporal.missingDateTips.length}</strong> · Outliers:{' '}
                <strong className="mono" style={{ color: outlierIds.length > 0 ? '#D55E00' : undefined }}>
                  {outlierIds.length}
                </strong>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
