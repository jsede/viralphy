import React from 'react';
import { Dna, GitBranch, Minimize2, Maximize2, Crosshair, X, Sparkles, Pin } from 'lucide-react';
import {
  classifyBranchMutation,
  getSubtreeTips,
  isNumericSupportLikeLabel,
  resolveNodeSupport,
  supportTypeDisplayLabel,
} from '@viralphy/core';
import { useWorkbenchStore } from '../store/workbenchStore.js';

export const CladeInspector: React.FC = () => {
  const tree = useWorkbenchStore((s) => s.tree);
  const metadata = useWorkbenchStore((s) => s.metadata);
  const alignment = useWorkbenchStore((s) => s.alignment);
  const parsimony = useWorkbenchStore((s) => s.parsimony);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const toggleCollapseNode = useWorkbenchStore((s) => s.toggleCollapseNode);
  const togglePinFocalTip = useWorkbenchStore((s) => s.togglePinFocalTip);
  const runRerootAtBranch = useWorkbenchStore((s) => s.runRerootAtBranch);
  const setHighlightedTips = useWorkbenchStore((s) => s.setHighlightedTips);
  const zoomGenomeWindow = useWorkbenchStore((s) => s.zoomGenomeWindow);

  if (!viewState.showCladeInspector) return null;

  const nodeId = viewState.selectedNodeId;
  const isSelected = nodeId !== null && tree !== null && nodeId >= 0 && nodeId < tree.nodeCount;
  const isTip = isSelected && tree!.isTip[nodeId!] === 1;
  const isPinnedFocal = isTip && (viewState.focalTipIds?.includes(nodeId!) ?? false);
  const isCollapsed = isSelected && viewState.collapsedNodeIds.includes(nodeId!);
  const subTips = isSelected ? getSubtreeTips(tree!, nodeId!) : [];
  const ann = isSelected ? tree!.annotations[nodeId!] : null;
  const bl = isSelected ? (tree!.branchLength[nodeId!] ?? Number.NaN) : Number.NaN;
  const muts = isSelected && parsimony ? (parsimony.branchMutations[nodeId!] ?? []) : [];

  const tipName = isTip ? tree!.names[nodeId!] ?? '' : '';
  const tipMetaRow = tipName && metadata ? metadata.rowsByTipName[tipName] : undefined;

  const rawInternalName = !isTip && isSelected ? (tree!.names[nodeId!] ?? '').trim() : '';
  const internalTitle =
    rawInternalName && !isNumericSupportLikeLabel(rawInternalName)
      ? rawInternalName
      : `Internal Clade #${nodeId}`;

  const resolvedSupport =
    isSelected && !isTip && tree
      ? resolveNodeSupport(tree, nodeId!, viewState.supportType, viewState.supportScale)
      : null;

  return (
    <aside className="inspector" data-testid="clade-inspector" aria-label="Clade and Mutations Inspector">
      <div className="panel-header">
        <div className="panel-header-title">
          <Dna size={13} color="#0072B2" />
          <span>Clade &amp; Mutations Inspector</span>
        </div>
        <button
          className="btn btn-xs"
          onClick={() => updateViewState({ showCladeInspector: false })}
          aria-label="Close Clade Inspector"
        >
          <X size={12} />
        </button>
      </div>

      <div className="inspector-body">
        {!isSelected ? (
          <div className="diag-box">
            <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Select any branch or tip</div>
            <div>
              Click an internal branch or tip on the phylogeny to inspect branch support/HPD intervals,
              collapse or reroot on that clade, and reveal Fitch parsimony defining nucleotide &amp;
              amino-acid substitutions.
            </div>
            {parsimony && (
              <div style={{ marginTop: 4 }} className="mono">
                Total reconstructed mutations: {parsimony.totalMutations} ({parsimony.homoplasicMutationCount} homoplasies)
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="diag-box">
              <div style={{ fontWeight: 700, color: 'var(--ink-primary)', wordBreak: 'break-all' }}>
                <GitBranch size={12} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                {isTip ? tipName : internalTitle}
              </div>
              <div className="mono" style={{ fontSize: 11 }}>
                {isTip ? 'Terminal tip' : `${subTips.length} descendant tips`} · Length:{' '}
                {Number.isFinite(bl) ? bl.toFixed(5) : 'NA'}
              </div>
              {resolvedSupport && resolvedSupport.type === 'node-id' && resolvedSupport.rawLabel && (
                <div className="mono" style={{ fontSize: 11 }} data-testid="inspector-support-line">
                  Node ID: <strong>{resolvedSupport.rawLabel}</strong>
                </div>
              )}
              {resolvedSupport && resolvedSupport.type !== 'node-id' && resolvedSupport.numericValue !== null && (
                <div className="mono" style={{ fontSize: 11 }} data-testid="inspector-support-line">
                  {supportTypeDisplayLabel(resolvedSupport.type)}:{' '}
                  <strong>{resolvedSupport.displayDetail}</strong>
                </div>
              )}
              {resolvedSupport &&
                resolvedSupport.type !== 'node-id' &&
                resolvedSupport.numericValue === null &&
                resolvedSupport.isNonNumericId && (
                  <div className="mono" style={{ fontSize: 11 }} data-testid="inspector-support-line">
                    Node ID: <strong>{resolvedSupport.rawLabel}</strong>
                  </div>
                )}
              {ann?.height95Hpd && (
                <div className="mono" style={{ fontSize: 11 }}>
                  95% HPD: [{ann.height95Hpd[0].toFixed(3)}, {ann.height95Hpd[1].toFixed(3)}]
                </div>
              )}

              <div className="btn-row" style={{ marginTop: 6 }}>
                {nodeId !== tree!.rootIndex && (
                  <button
                    className="btn btn-xs"
                    onClick={() => void runRerootAtBranch(nodeId!, 0.5)}
                  >
                    <Crosshair size={11} /> Reroot Here
                  </button>
                )}
                {!isTip && nodeId !== tree!.rootIndex && (
                  <button
                    data-testid="btn-collapse-clade"
                    className="btn btn-xs"
                    onClick={() => toggleCollapseNode(nodeId!)}
                  >
                    {isCollapsed ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
                    {isCollapsed ? 'Expand' : 'Collapse'}
                  </button>
                )}
                {isTip && (
                  <button
                    data-testid="btn-pin-focal"
                    className={`btn btn-xs ${isPinnedFocal ? 'btn-toggle active' : ''}`}
                    onClick={() => togglePinFocalTip(nodeId!)}
                    title="Pin this tip for Focal Callouts label mode"
                  >
                    <Pin size={11} /> {isPinnedFocal ? 'Pinned Focal' : 'Pin Focal'}
                  </button>
                )}
                <button
                  className="btn btn-xs"
                  onClick={() => setHighlightedTips(subTips)}
                >
                  <Sparkles size={11} /> Highlight ({subTips.length})
                </button>
              </div>
            </div>

            {tipMetaRow && (
              <div>
                <h3 className="section-title">Tip Metadata</h3>
                <div className="diag-box">
                  {Object.entries(tipMetaRow).map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <span style={{ color: 'var(--ink-muted)' }}>{k}</span>
                      <span className="mono" style={{ fontWeight: 600 }}>
                        {v === null ? 'NA' : String(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h3 className="section-title">
                <span>Branch Mutations (Fitch)</span>
                <span className="mono">{muts.length}</span>
              </h3>

              {!alignment ? (
                <div className="diag-box">
                  Drop an aligned viral <span className="mono">.fasta</span> (and optional{' '}
                  <span className="mono">.gff3</span>) to reconstruct defining NT &amp; AA mutations.
                </div>
              ) : muts.length === 0 ? (
                <div className="diag-box">No reconstructed nucleotide substitutions on this branch.</div>
              ) : (
                <div className="mut-list">
                  {muts.map((m, idx) => {
                    const cls = classifyBranchMutation(m, subTips.length);
                    return (
                      <button
                        key={`${m.site}-${idx}`}
                        className={`mut-row ${cls === 'homoplasy' ? 'homoplasy' : ''}`}
                        onClick={() => {
                          const lo = Math.max(1, m.site - 30);
                          const hi = Math.min(alignment.length, m.site + 30);
                          updateViewState({ showSnpTrack: true, genomeWindow: [lo, hi] });
                          zoomGenomeWindow([lo, hi]);
                        }}
                        title="Click to zoom SNP/Codon track directly to this site"
                      >
                        <div>
                          <div className="mono" style={{ fontWeight: 700, fontSize: 11.5 }}>
                            {m.aaLabel && !m.isSynonymous ? m.aaLabel : m.ntLabel}
                          </div>
                          <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                            {m.ntLabel}
                            {m.gene ? ` · ${m.gene}` : ''} · CI={m.consistencyIndex.toFixed(2)}
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                          {cls === 'homoplasy' ? (
                            <span className="badge badge-homo" data-testid="mut-badge-homoplasy">
                              Homoplasy ×{m.occurrenceCount}
                            </span>
                          ) : cls === 'autapomorphy' ? (
                            <span className="badge badge-autap" data-testid="mut-badge-autapomorphy">
                              Autapomorphy
                            </span>
                          ) : (
                            <span className="badge badge-synap" data-testid="mut-badge-synapomorphy">
                              Synapomorphy
                            </span>
                          )}
                          {m.aaLabel && (
                            <span className={`badge ${m.isSynonymous ? 'badge-syn' : 'badge-nonsyn'}`}>
                              {m.isSynonymous ? 'Syn' : 'Non-syn'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
