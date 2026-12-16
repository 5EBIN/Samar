// Types for the commonmark-spec devDependency (test data only, round 13 answer 4).
declare module 'commonmark-spec' {
  const spec: { tests: { markdown: string; html: string; section: string; number: number }[] };
  export default spec;
}
