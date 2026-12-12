import { diffWords } from "@/lib/text";

export function Diff({ from, to, className = "diff" }: { from: string; to: string; className?: string }) {
  const ops = diffWords(from, to);
  return (
    <div className={className}>
      {ops.map((o, i) => (
        <span key={i}>
          {i > 0 && " "}
          {o.t === "=" ? o.text : o.t === "-" ? <del>{o.text}</del> : <ins>{o.text}</ins>}
        </span>
      ))}
    </div>
  );
}
