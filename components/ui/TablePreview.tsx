'use client';
/** The demo's tbl(): a header row and up to max body rows, scrolling, with a note when rows are left out. */
export default function TablePreview({ rows, max = 60, label }: { rows: string[][]; max?: number; label: string }) {
  if (!rows.length) return <p className="sub">No rows.</p>;
  const [h, ...b] = rows as [string[], ...string[][]];
  return (
    <>
      <div className="scroll tp" role="region" aria-label={label} tabIndex={0}>
        <table>
          <thead><tr>{h.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
          <tbody>{b.slice(0, max).map((r, ri) => <tr key={ri}>{h.map((_, i) => <td key={i}>{r[i] ?? ''}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {b.length > max && <p className="note mt6">Showing {max} of {b.length.toLocaleString('en')} rows.</p>}
    </>
  );
}
