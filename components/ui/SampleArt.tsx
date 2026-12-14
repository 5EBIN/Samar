// The sample picture (the canvas engine's sampleImage: a blue gradient with 260 soft circles and "sample.png") drawn
// as SVG from the same numbers, so the page shows it from the first paint instead of after the scripts load and the
// canvas draws it. The tools still work on the PNG the canvas engine makes; this is only its preview.
const CIRCLES: [number, number, number, number, number][] = [];
for (let i = 0, s = 11; i < 260; i++) { s = s * 16807 % 2147483647; CIRCLES.push([s % 1400, (s >> 5) % 900, 8 + s % 70, 190 + s % 70, 45 + s % 35]); }

export default function SampleArt({ label }: { label: string }) {
  return (
    <svg className="sampleart" viewBox="0 0 1400 900" role="img" aria-label={label}>
      <defs><linearGradient id="sagr" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1400" y2="900"><stop offset="0" stopColor="#1D4ED8" /><stop offset="1" stopColor="#93C5FD" /></linearGradient></defs>
      <rect width="1400" height="900" fill="url(#sagr)" />
      {CIRCLES.map(([x, y, r, h, l], i) => <circle key={i} cx={x} cy={y} r={r} fill={`hsl(${h} 75% ${l}%)`} fillOpacity={0.5} />)}
      <text x="60" y="820" fill="#fff" fontWeight="bold" fontSize="64" fontFamily="sans-serif">sample.png</text>
    </svg>
  );
}
