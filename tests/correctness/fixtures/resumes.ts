// 10 resumes for the ATS checker (group 11 part 5), written for this test. BASE meets every check for SAMPLE_JOB;
// each case changes BASE in a known way, and `issues` lists exactly what the checker should report, nothing more.
export const BASE = `Omar Haddad
Frontend Engineer (React) · omar.h@example.com · +971 55 123 4567

SUMMARY
Frontend engineer with 4 years building production React and TypeScript apps.

EXPERIENCE
Frontend Engineer, Retail web team (2021–2025)
- Built 12 production React and TypeScript apps with Next.js server-side rendering
- Designed 20 REST API endpoints backed by SQL (PostgreSQL) for 3 product teams
- Wrote 900 automated tests with Jest and maintained CI/CD pipelines in GitHub Actions
- Deployed 8 services on AWS with Docker, cutting release time 40%
- Presented weekly to designers and product stakeholders, improving handoff time 25%

EDUCATION
BSc Computer Science, 2021

SKILLS
React, TypeScript, Next.js, SQL, REST API, Jest, CI/CD, AWS, Docker, Git`;

export type Issues = { missingKeywords: string[]; sections: number; weakVerb: number; noNumber: number; warnings: string[] };
export const NONE: Issues = { missingKeywords: [], sections: 5, weakVerb: 0, noNumber: 0, warnings: [] };
const sub = (a: string, b: string) => { if (!BASE.includes(a)) throw new Error(`fixture: ${a} not in BASE`); return BASE.replace(a, b); };

export const RESUMES: { name: string; text: string; issues: Issues }[] = [
  { name: 'No email address', text: sub(' · omar.h@example.com', ''), issues: { ...NONE, sections: 4, warnings: ['No email address found in the extracted text.'] } },
  { name: 'No education section', text: sub('EDUCATION\nBSc Computer Science, 2021\n\n', ''), issues: { ...NONE, sections: 4 } },
  { name: 'Bullets without numbers', text: sub('Built 12 production', 'Built production').replace('Designed 20 REST API endpoints backed by SQL (PostgreSQL) for 3 product teams', 'Designed REST API endpoints backed by SQL (PostgreSQL) for product teams').replace('Wrote 900 automated', 'Wrote automated'), issues: { ...NONE, noNumber: 3 } },
  { name: 'Weak verbs', text: sub('- Built 12', '- Worked on 12').replace('- Designed 20', '- Helped with 20'), issues: { ...NONE, weakVerb: 2 } },
  { name: 'No AWS or Docker', text: sub('- Deployed 8 services on AWS with Docker, cutting release time 40%', '- Deployed 8 services on a shared server, cutting release time 40%').replace(', AWS, Docker', ''), issues: { ...NONE, missingKeywords: ['aws', 'docker'] } },
  { name: 'Table layout', text: sub('SKILLS\nReact, TypeScript', 'SKILLS\nReact\t| TypeScript'), issues: { ...NONE, warnings: ['Tables or tab layouts found; columns may be read out of order.'] } },
  { name: 'Scanned PDF, almost no text', text: 'Omar Haddad\nomar.h@example.com\nSKILLS', issues: { missingKeywords: ['typescript', 'react', 'next.js', 'sql', 'docker', 'ci/cd', 'rest api', 'testing', 'aws', 'communication'], sections: 1, weakVerb: 0, noNumber: 0, warnings: ['Very little text found. If this is a scanned or image PDF, an ATS cannot read it.'] } },
  { name: 'No summary or skills heading', text: sub('SUMMARY\nFrontend engineer with 4 years building production React and TypeScript apps.\n\n', '').replace('SKILLS\n', 'TOOLS\n'), issues: { ...NONE, sections: 3 } },
  { name: 'No Next.js', text: sub(' with Next.js server-side rendering', '').replace(' Next.js,', ''), issues: { ...NONE, missingKeywords: ['next.js'] } },
  { name: 'No communication', text: sub('- Presented weekly to designers and product stakeholders, improving handoff time 25%', '- Shipped 30 releases, improving handoff time 25%'), issues: { ...NONE, missingKeywords: ['communication'] } },
];
