/** hook: an optional first line above the description, e.g. the PDF tools' deadline line (Sebin, 2026-12-18). */
export default function ToolHead({ name, sub, badge, hook }: { name: string; sub: string; badge?: string; hook?: string }) {
  return <div className="ph"><div><h1>{name}</h1>{hook && <p className="hook">{hook}</p>}<p className="sub">{sub}</p></div>{badge && <span className="badge">{badge}</span>}</div>;
}
