export default function ToolHead({ name, sub }: { name: string; sub: string }) {
  return <div className="ph"><div><h1>{name}</h1><p className="sub">{sub}</p></div></div>;
}
