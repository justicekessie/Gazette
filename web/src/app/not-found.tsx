import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page" style={{ textAlign: "center", paddingTop: 80 }}>
      <h1>Page not found</h1>
      <p className="muted">The page you asked for does not exist, or you do not have access to it.</p>
      <Link className="btn primary" href="/">Back to bills</Link>
    </div>
  );
}
