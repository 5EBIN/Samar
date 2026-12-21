// Structured data as a JSON data block. Not executed, so the CSP's script-src does not apply and
// scripts/externalize-inline-scripts.mjs leaves it inline; "<" is escaped so the text can never close the element.
export default function JsonLd({ data }: { data: object | object[] }) {
  return <script type="application/ld+json">{JSON.stringify(data).replace(/</g, '\\u003c')}</script>;
}
