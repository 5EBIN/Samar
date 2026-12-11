export default function ToolHead({ name, sub, badge }: { name: string; sub: string; badge?: string }) {
  return <div className="ph"><div><h1>{name}</h1><p className="sub">{sub}</p></div>{badge && <span className="badge">{badge}</span>}</div>;
}
