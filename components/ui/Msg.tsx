export type MsgState = { kind: 'ok' | 'err'; text: string } | null;
export default function Msg({ m }: { m: MsgState }) {
  return m ? <div className={`msg ${m.kind}`} role={m.kind === 'err' ? 'alert' : 'status'}>{m.text}</div> : null;
}
