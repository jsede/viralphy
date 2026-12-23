import React from 'react';
import {
  Dna,
  GitBranch,
  Minimize2,
  Maximize2,
  Crosshair,
  X,
  Sparkles,
  Pin,
  Tag,
  Scissors,
  ZoomIn,
  AlertTriangle,
} from 'lucide-react';
import {
  classifyBranchMutation,
  formatCladeEpidemiologicalSubtext,
  getSubtreeTips,
  isNumericSupportLikeLabel,
  resolveNodeSupport,
  supportTypeDisplayLabel,
} from '@viralphy/core';
import { useWorkbenchStore } from '../store/workbenchStore.js';

export const CladeInspector: React.FC = () => {
  const tree = useWorkbenchStore((s) => s.tree);
  const sourceTree = useWorkbenchStore((s) => s.sourceTree);
  const fullTreeSnapshot = useWorkbenchStore((s) => s.fullTreeSnapshot);
  const metadata = useWorkbenchStore((s) => s.metadata);
  const alignment = useWorkbenchStore((s) => s.alignment);
  const parsimony = useWorkbenchStore((s) => s.parsimony);
  const busy = useWorkbenchStore((s) => s.busy);
  const viewState = useWorkbenchStore((s) => s.viewState);
  const updateViewState = useWorkbenchStore((s) => s.updateViewState);
  const toggleCollapseNode = useWorkbenchStore((s) => s.toggleCollapseNode);
  const togglePinFocalTip = useWorkbenchStore((s) => s.togglePinFocalTip);
  const togglePinStudyIsolate = useWorkbenchStore((s) => s.togglePinStudyIsolate);
  const togglePinMutationBranch = useWorkbenchStore((s) => s.togglePinMutationBranch);
  const setCustomCladeLabel = useWorkbenchStore((s) => s.setCustomCladeLabel);
  const runRerootAtBranch = useWorkbenchStore((s) => s.runRerootAtBranch);
  const extractCladeSubtree = useWorkbenchStore((s) => s.extractCladeSubtree);
  const setInsetCladeFromNode = useWorkbenchStore((s) => s.setInsetCladeFromNode);
  const pruneTipNodes = useWorkbenchStore((s) => s.pruneTipNodes);
  const setHighlightedTips = useWorkbenchStore((s) => s.setHighlightedTips);

  if (!viewState.showCladeInspector) return null;

  const isCroppedTree = Boolean(
    fullTreeSnapshot !== null || (sourceTree && tree && sourceTree.tipCount > tree.tipCount)
  );
  const refTipExcluded = Boolean(
    viewState.referenceTipName &&
      tree &&
      !tree.tipIndices.some((id) => tree.names[id] === viewState.referenceTipName)
  );

  const nodeId = viewState.selectedNodeId;
  const isSelected = nodeId !== null && tree !== null && nodeId >= 0 && nodeId < tree.nodeCount;
  const isTip = isSelected && tree!.isTip[nodeId!] === 1;
  const isInternalNonRoot = isSelected && !isTip && nodeId !== tree!.rootIndex;
  const isPinnedFocal = isTip && (viewState.focalTipIds?.includes(nodeId!) ?? false);
  const isPinnedMutation =
    isInternalNonRoot && (viewState.pinnedMutationNodeIds?.includes(nodeId!) ?? false);
  const isCollapsed = isSelected && viewState.collapsedNodeIds.includes(nodeId!);
  const subTips = isSelected ? getSubtreeTips(tree!, nodeId!) : [];
  const subTipNames = isSelected ? subTips.map((id) => tree!.names[id] ?? `tip_${id}`) : [];
  const canPruneSelection =
    isSelected && tree !== null && nodeId !== tree.rootIndex && tree.tipCount - subTips.length >= 2;
  const epiSubtext = isInternalNonRoot
    ? formatCladeEpidemiologicalSubtext(subTipNames, metadata)
    : '';
  const customCladeLabel = isInternalNonRoot ? (viewState.customCladeLabels?.[nodeId!] ?? '') : '';
  const ann = isSelected ? tree!.annotations[nodeId!] : null;
  const bl = isSelected ? (tree!.branchLength[nodeId!] ?? Number.NaN) : Number.NaN;
  const muts = isSelected && parsimony ? (parsimony.branchMutations[nodeId!] ?? []) : [];
  const isProteinAlignment = alignment?.alphabet === 'aa';

  const tipName = isTip ? tree!.names[nodeId!] ?? '' : '';
  const tipMetaRow = tipName && metadata ? metadata.rowsByTipName[tipName] : undefined;

  const rawInternalName = !isTip && isSelected ? (tree!.names[nodeId!] ?? '').trim() : '';
  const internalTitle =
    customCladeLabel ||
    (rawInternalName && !isNumericSupportLikeLabel(rawInternalName)
      ? rawInternalName
      : `Internal Clade #${nodeId}`);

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
        {((isCroppedTree && parsimony) || refTipExcluded) && (
          <div className="diag-box diag-warn" data-testid="inspector-crop-warning" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
              <AlertTriangle size={12} />
              <span>Cropped Tree Polarization Notice</span>
            </div>
            <div>
              {isCroppedTree && parsimony && (
                <>
                  Fitch parsimony states are polarized relative to the{' '}
                  <strong>cropped subtree root</strong> ({tree?.tipCount ?? 0}/
                  {sourceTree?.tipCount ?? fullTreeSnapshot?.tree.tipCount ?? tree?.tipCount ?? 0}{' '}
                  tips; excluded outgroups are not used to polarize basal mutations).
                </>
              )}
              {refTipExcluded && (
                <>
                  {isCroppedTree && parsimony ? ' ' : ''}
                  Reference sequence <strong className="mono">{viewState.referenceTipName}</strong>{' '}
                  is outside the active subtree (site numbering still uses the full alignment).
                </>
              )}
            </div>
          </div>
        )}
        {!isSelected ? (
          <div className="diag-box">
            <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>Select any branch or tip</div>
            <div>
              Click an internal branch or tip on the phylogeny to inspect branch support/HPD intervals,
              assign a custom clade callout label, pin defining mutations onto the figure, extract a
              focused Panel B subtree, or prune/reroot cleanly.
            </div>
            {parsimony && (
              <div style={{ marginTop: 4 }} className="mono">
                Total reconstructed {isProteinAlignment ? 'AA ' : ''}mutations: {parsimony.totalMutations} ({parsimony.homoplasicMutationCount} homoplasies)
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
                    disabled={busy}
                    onClick={() => void runRerootAtBranch(nodeId!, 0.5)}
                  >
                    <Crosshair size={11} /> Reroot Here
                  </button>
                )}
                {isInternalNonRoot && subTips.length >= 2 && (
                  <>
                    <button
                      data-testid="btn-extract-subtree"
                      className="btn btn-xs"
                      disabled={busy}
                      onClick={() => void extractCladeSubtree(nodeId!)}
                      title="Open this clade as a standalone focused figure — non-destructive with 1-click Return to Full Tree"
                    >
                      <ZoomIn size={11} /> Focus Subtree
                    </button>
                    <button
                      data-testid="btn-set-inset-clade"
                      className="btn btn-xs"
                      disabled={busy}
                      onClick={() => setInsetCladeFromNode(nodeId!)}
                      title="Compose linked Overview (Panel A) + Magnified Inset (Panel B) focused on this clade"
                    >
                      <ZoomIn size={11} /> Panel B Inset
                    </button>
                  </>
                )}
                {isInternalNonRoot && (
                  <button
                    data-testid="btn-collapse-clade"
                    className="btn btn-xs"
                    onClick={() => toggleCollapseNode(nodeId!)}
                  >
                    {isCollapsed ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
                    {isCollapsed ? 'Expand' : 'Collapse'}
                  </button>
                )}
                {isInternalNonRoot && alignment && (
                  <button
                    data-testid="btn-pin-branch-mutations"
                    className={`btn btn-xs ${isPinnedMutation ? 'btn-toggle active' : ''}`}
                    onClick={() => togglePinMutationBranch(nodeId!)}
                    title="Pin this branch's reconstructed mutations directly onto the exported figure & lollipop strip"
                  >
                    <Pin size={11} /> {isPinnedMutation ? 'Pinned on Figure' : 'Pin Mutations'}
                  </button>
                )}
                {isTip && (
                  <>
                    <button
                      data-testid="btn-pin-focal"
                      className={`btn btn-xs ${isPinnedFocal ? 'btn-toggle active' : ''}`}
                      onClick={() => togglePinFocalTip(nodeId!)}
                      title="Pin this tip for Focal Callouts / Spotlight mode"
                    >
                      <Pin size={11} /> {isPinnedFocal ? 'Pinned Focal' : 'Pin Focal'}
                    </button>
                    {tipName && (
                      <button
                        data-testid="btn-pin-study-isolate"
                        className={`btn btn-xs ${
                          viewState.studyIsolates?.mode === 'pinned' &&
                          (viewState.studyIsolates.tipIds ?? []).includes(tipName)
                            ? 'btn-toggle active'
                            : ''
                        }`}
                        onClick={() => togglePinStudyIsolate(tipName)}
                        title="Mark this tip as a Study Isolate (renders label in bold)"
                      >
                        <strong>B</strong>{' '}
                        {viewState.studyIsolates?.mode === 'pinned' &&
                        (viewState.studyIsolates.tipIds ?? []).includes(tipName)
                          ? 'Study Isolate'
                          : 'Mark Study'}
                      </button>
                    )}
                  </>
                )}
                <button
                  className="btn btn-xs"
                  onClick={() => setHighlightedTips(subTips)}
                >
                  <Sparkles size={11} /> Highlight ({subTips.length})
                </button>
                {canPruneSelection && (
                  <button
                    data-testid="btn-prune-selection"
                    className="btn btn-xs btn-danger-subtle"
                    disabled={busy}
                    onClick={() =>
                      void pruneTipNodes(
                        subTips,
                        isTip ? `Prune tip ${tipName}` : `Drop clade (${subTips.length} tips)`
                      )
                    }
                    title="Prune from tree while preserving exact patristic distances among surviving taxa (reversible via Undo)"
                  >
                    <Scissors size={11} /> {isTip ? 'Prune Tip' : `Drop Clade (${subTips.length})`}
                  </button>
                )}
              </div>
            </div>

            {isInternalNonRoot && (
              <div className="diag-box" data-testid="custom-clade-callout-box">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontWeight: 600, color: 'var(--ink-primary)', fontSize: 11 }}>
                    <Tag size={11} style={{ verticalAlign: '-1.5px', marginRight: 4 }} />
                    Clade Callout Label
                  </span>
                  {customCladeLabel && (
                    <button
                      type="button"
                      className="btn btn-xs"
                      data-testid="btn-clear-clade-label"
                      style={{ padding: '1px 5px', fontSize: 10 }}
                      onClick={() => setCustomCladeLabel(nodeId!, '')}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  data-testid="input-custom-clade-label"
                  className="input-text"
                  style={{ height: 25, fontSize: 11.5 }}
                  placeholder="e.g. 2024–25 Re-emergence Wave"
                  value={customCladeLabel}
                  onChange={(e) => setCustomCladeLabel(nodeId!, e.target.value)}
                />
                <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }} data-testid="clade-subtext-preview">
                  Subtext: {epiSubtext}
                </div>
              </div>
            )}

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
                <span>Branch Mutations (Fitch{isProteinAlignment ? ' AA' : ''})</span>
                <span className="mono">{muts.length}</span>
              </h3>

              {!alignment ? (
                <div className="diag-box">
                  Drop an aligned viral <span className="mono">.fasta</span> / <span className="mono">.faa</span> (and optional{' '}
                  <span className="mono">.gff3</span>) to reconstruct defining NT &amp; AA mutations.
                </div>
              ) : muts.length === 0 ? (
                <div className="diag-box">
                  No reconstructed {isProteinAlignment ? 'amino-acid' : 'nucleotide'} substitutions on this branch.
                </div>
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
                          updateViewState({
                            layoutMode:
                              viewState.layoutMode === 'circular'
                                ? 'rectangular'
                                : viewState.layoutMode,
                            genomeTrackMode: 'snp-matrix',
                            showSnpTrack: true,
                            genomeWindow: [lo, hi],
                          });
                        }}
                        title="Click to zoom SNP/Residue track directly to this site"
                      >
                        <div>
                          <div className="mono" style={{ fontWeight: 700, fontSize: 11.5 }}>
                            {m.aaLabel && !m.isSynonymous ? m.aaLabel : m.ntLabel}
                          </div>
                          <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                            {isProteinAlignment
                              ? `col ${m.site}${m.refSiteLabel ? ` (ref ${m.refSiteLabel})` : ''}`
                              : `${m.ntLabel}${m.gene ? ` · ${m.gene}` : ''}`}
                            {' · '}CI={m.consistencyIndex.toFixed(2)}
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
                          {m.aaLabel && !isProteinAlignment && (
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
