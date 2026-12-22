/**
 * Client-side file type detection and local Blob download helpers (zero network egress).
 */

export type DetectedFileKind = 'tree' | 'metadata' | 'recombination' | 'fasta' | 'gff3' | 'vphy';

export function detectDroppedFileKind(filename: string, content: string): DetectedFileKind {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.vphy')) return 'vphy';
  if (
    lower.endsWith('.fa') ||
    lower.endsWith('.fasta') ||
    lower.endsWith('.fna') ||
    lower.endsWith('.faa') ||
    lower.endsWith('.aln')
  ) {
    return 'fasta';
  }
  if (lower.endsWith('.gff') || lower.endsWith('.gff3')) return 'gff3';
  if (
    lower.endsWith('.nwk') ||
    lower.endsWith('.newick') ||
    lower.endsWith('.tree') ||
    lower.endsWith('.tre') ||
    lower.endsWith('.treefile') ||
    lower.endsWith('.contree') ||
    lower.endsWith('.nex') ||
    lower.endsWith('.nexus')
  ) {
    return 'tree';
  }
  if (lower.endsWith('.json')) {
    const trimmed = content.trimStart();
    if (trimmed.includes('"schemaVersion"') && trimmed.includes('"viewState"')) {
      return 'vphy';
    }
    return 'tree'; // Auspice JSON
  }

  // Content inspection for TSV/CSV or unknown extension
  const trimmed = content.trimStart();
  if (trimmed.startsWith('>')) return 'fasta';
  if (trimmed.startsWith('##gff-version')) return 'gff3';
  if (/^#nexus\b/i.test(trimmed) || trimmed.startsWith('(')) return 'tree';

  const firstLine = (trimmed.split(/\r?\n/)[0] ?? '').toLowerCase();
  const cols = firstLine.split(/[\t,]/).map((c) => c.trim());
  const hasStartEnd =
    (cols.includes('start') || cols.includes('bp_start') || cols.includes('breakpoint_start')) &&
    (cols.includes('end') || cols.includes('bp_end') || cols.includes('breakpoint_end'));
  const hasRecombHints =
    lower.includes('recomb') ||
    lower.includes('breakpoint') ||
    cols.includes('major_parent') ||
    cols.includes('minor_parent') ||
    cols.includes('recombinant');
  if (hasStartEnd && hasRecombHints) {
    return 'recombination';
  }

  return 'metadata';
}

export function triggerBlobDownload(data: Blob | Uint8Array | string, filename: string, mimeType: string): void {
  const blob =
    data instanceof Blob
      ? data
      : typeof data === 'string'
        ? new Blob([data], { type: mimeType })
        : new Blob([new Uint8Array(data)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}
