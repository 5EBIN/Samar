import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="page">
      <h1>Page not found</h1>
      <p className="sub">This page does not exist. Every tool is listed on the home page.</p>
      <p><Link className="btn p" href="/">Browse tools</Link></p>
    </div>
  );
}
