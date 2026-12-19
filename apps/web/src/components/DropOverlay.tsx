import React from 'react';
import { UploadCloud } from 'lucide-react';

interface DropOverlayProps {
  visible: boolean;
}

export const DropOverlay: React.FC<DropOverlayProps> = ({ visible }) => {
  if (!visible) return null;
  return (
    <div className="drop-overlay" role="dialog" aria-label="Drop phylogenetic files">
      <div className="drop-card">
        <UploadCloud size={32} color="#0072B2" style={{ marginBottom: 8 }} />
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
          Drop files to analyze locally in browser
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
          Trees (.nwk, .nexus, Auspice .json) · Metadata (.tsv, .csv — hot-reloads without resetting view)
          <br />
          Genomes (.fasta, .gff3, recombination .tsv) · Sessions (.vphy)
        </div>
      </div>
    </div>
  );
};
