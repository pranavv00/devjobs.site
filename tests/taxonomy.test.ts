import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROLES,
  TECHNOLOGIES,
  classifyRole,
  detectSkills,
  displayTags,
  isTechRole,
  techsInTag,
} from '../src/shared/taxonomy';
import { ROLE_INFO, TECH_LABELS, isEngineeringRole } from '../src/shared/vocabulary';

const skills = (input: Parameters<typeof detectSkills>[0]) =>
  detectSkills(input).map((skill) => skill.slug);

test('registry has unique slugs within the agreed size and a browser-safe label mirror', () => {
  assert.ok(TECHNOLOGIES.length >= 45 && TECHNOLOGIES.length <= 70, `${TECHNOLOGIES.length}`);
  assert.equal(new Set(TECHNOLOGIES.map((t) => t.slug)).size, TECHNOLOGIES.length);
  assert.equal(new Set(ROLES.map((r) => r.slug)).size, ROLES.length);
  for (const tech of TECHNOLOGIES) assert.ok(/^[a-z0-9-]+$/.test(tech.slug), tech.slug);
  assert.deepEqual(
    TECH_LABELS,
    Object.fromEntries(TECHNOLOGIES.map((t) => [t.slug, t.label])),
    'vocabulary.ts must mirror taxonomy labels',
  );
  assert.deepEqual(
    ROLE_INFO,
    Object.fromEntries(
      ROLES.map((r) => [r.slug, { label: r.label, plural: r.plural, kind: r.kind }]),
    ),
  );
  for (const role of ROLES) assert.equal(isEngineeringRole(role.slug), isTechRole(role.slug));
});

// Real sentences from the 2026-12 snapshot.
test('description lists of alternatives do not tag every language (FanDuel security role)', () => {
  const description =
    "Demonstrated experience attacking and pivoting through modern cloud-native infrastructures (AWS/GCP), container/orchestration environments (Kubernetes), and complex identity fabrics (Okta, Azure AD/Entra ID). Proficiency in developing custom tradecraft, C2 frameworks, evasion techniques, and automation tooling in Python, Go, Rust, or C/C++. FanDuel Group is a subsidiary of Flutter Entertainment, the world's largest sports betting and gaming operator.";
  const found = skills({ title: 'Senior Staff Security Engineer', description });
  for (const absent of ['python', 'go', 'rust', 'cpp', 'c', 'flutter'])
    assert.ok(!found.includes(absent), `${absent} must not be detected: ${found}`);
  assert.ok(found.includes('kubernetes'));
});

test('Go needs programming evidence; the verb, Go-to-market and Go-Live never count', () => {
  for (const description of [
    'Go beyond the expected. Go deep on customer problems. Go!',
    'Own our go-to-market motion and Go-To-Market strategy.',
    'Du verantwortest Lucanet‑Projekte von Konzept bis Go‑Live. Nach Go‑Live unterstützen.',
    'We use Django and MongoDB.',
  ])
    assert.ok(!skills({ title: 'Engineer', description }).includes('go'), description);
  assert.ok(!skills({ title: 'Go-To-Market Engineer' }).includes('go'));
  assert.deepEqual(skills({ title: 'Software Engineer (Golang)' }), ['go']);
  assert.deepEqual(skills({ title: 'Backend Engineer (Go), Primitives' }), ['go']);
  assert.ok(
    skills({
      title: 'Engineer',
      description: 'Experience with golang. Salary & Benefits: gross salary.',
    }).includes('go'),
  );
  assert.ok(
    skills({
      title: 'Engineer',
      description:
        'Under the hood: Go, React and AI help us ship. Lead our distributed systems in Go — making calls.',
    }).includes('go'),
  );
});

test('ambiguous names: Swift, Rust, R, C, Java vs JavaScript, .NET, Salesforce name-drops', () => {
  const has = (slug: string, title: string, description = '') =>
    skills({ title, description }).includes(slug);
  // Swift: the adjective, the SWIFT banking network and OpenStack Swift are not the language.
  assert.equal(
    has('swift', 'Payments Engineer', 'Swift onboarding. Integrate with SWIFT and SEPA.'),
    false,
  );
  assert.equal(
    has(
      'swift',
      'Senior Ceph Storage Engineer',
      'RBD, RGW (S3/Swift), and CephFS. Cinder, Swift, Manila integrations with Ceph.',
    ),
    false,
  );
  assert.equal(has('swift', 'iOS Developer', 'Strong native iOS experience using SwiftUI.'), true);
  assert.equal(has('rust', 'Data Analyst', 'Our offices are in the Rust Belt.'), false);
  assert.equal(has('r', 'R&D Engineer', 'Lead R&D efforts. Series C funded.'), false);
  assert.equal(
    has('r', 'Analyst', 'Proficiency in SQL and Python/R for statistical analysis.'),
    true,
  );
  assert.equal(has('c', 'C-Level Assistant', 'Support the C-level team.'), false);
  assert.equal(
    has('c', 'Engineer', 'Strong programming experience with Embedded C and C++.'),
    true,
  );
  assert.equal(has('java', 'Engineer', 'We write JavaScript and TypeScript.'), false);
  assert.equal(has('javascript', 'Engineer', 'We write JavaScript and TypeScript.'), true);
  assert.equal(
    has('dotnet', 'Engineer', 'Email us at jobs@example.net or visit example.net.'),
    false,
  );
  assert.equal(has('dotnet', 'Engineer', 'Build services with C#/.NET and ASP.NET Core.'), true);
  assert.equal(
    has(
      'salesforce',
      'Engineer',
      'Customers including Anthropic, Bloomberg, NVIDIA, Microsoft, and Salesforce, rely on Grafana Labs.',
    ),
    false,
  );
  assert.equal(has('llm', 'Marketer', 'We are an AI company.'), false);
});

test('skills are ordered by evidence tier and capped', () => {
  const found = detectSkills({
    title: 'Senior React engineer',
    description: 'Build with React. Use TypeScript & Python. Python services on AWS.',
    tags: ['PostgreSQL'],
  });
  assert.deepEqual(
    found.map((s) => [s.slug, s.tier]),
    [
      ['react', 'title'],
      ['postgresql', 'tag'],
      ['python', 'description'],
      ['typescript', 'description'],
      ['aws', 'description'],
    ],
  );
  const many = skills({
    title: 'Engineer',
    description: TECHNOLOGIES.filter((t) => !t.ambiguous && t.aliases.length)
      .map((t) => `We use ${t.aliases[0]}.`)
      .join('\n'),
  });
  assert.equal(many.length, 8);
});

test('long sprayed tag lists need corroboration; curated short lists and categories map', () => {
  const sprayed = [
    'design',
    'hr',
    'sys admin',
    'infosec',
    'education',
    'customer support',
    'dev',
    'marketing',
    'exec',
    'payroll',
    'c',
    'admin',
    'senior',
    'ops',
    'golang',
    'medical',
    'recruiter',
  ];
  assert.deepEqual(
    skills({ title: 'Senior Associate People Team', tags: sprayed, description: 'People ops.' }),
    [],
  );
  assert.deepEqual(skills({ title: 'Engineer', tags: ['golang'] }), ['go']);
  assert.deepEqual(techsInTag('Full-Stack-JavaScript-Engineer'), ['javascript']);
  assert.deepEqual(techsInTag('C++-Developer'), ['cpp']);
  assert.deepEqual(techsInTag('.NET-Developer'), ['dotnet']);
  assert.deepEqual(techsInTag('Go-To-Market-Manager'), []);
  assert.deepEqual(techsInTag('Machine-Learning-Engineer'), ['machine-learning']);
  // Categories are broad sets: they need a description mention.
  assert.deepEqual(
    skills({ title: 'Engineer', categories: ['Java-Developer'], description: 'Kotlin.' }),
    ['kotlin'],
  );
  assert.ok(
    skills({
      title: 'Engineer',
      categories: ['Java-Developer'],
      description: 'Java 17 services.',
    }).includes('java'),
  );
});

test('roles from real titles, with categories refining generic titles', () => {
  const cases: [string, string | undefined, string[]?][] = [
    ['Senior Staff Security Engineer', 'security'],
    ['Engenheiro(a) de Dados & IA', 'data-engineer'],
    ['Senior Juju Software Engineer (Go)', 'software-engineer'],
    ['Software Engineer', 'backend', ['Software-Engineer', 'Backend-Engineer', 'Developer']],
    ['Senior Back-end Developer', 'backend'],
    ['Senior Full Stack Engineer | Experimentation - Product Analytics', 'full-stack'],
    ['iOS Developer - AI Finance Agent', 'ios'],
    ['Software Engineer II (Mobile Developer - Android/Kotlin)', 'android'],
    ['Senior Flutter Developer', 'mobile'],
    ['Site Reliability Engineer', 'sre'],
    ['Staff DevOps Engineer', 'devops'],
    ['Senior Platform Engineer', 'platform'],
    ['Data Analyst II', 'data-analyst'],
    ['Senior Data Scientist', 'data-scientist'],
    ['AI Engineer', 'ml-engineer'],
    ['Research Scientist, Alignment', 'ml-research'],
    ['QA Automation Engineer', 'qa'],
    ['Engineering Manager - Public Cloud, Python, Golang', 'engineering-manager'],
    ['Solutions Architect', 'architect'],
    ['Senior Salesforce Administrator (Service Cloud)', 'erp-crm'],
    ['Embedded Software Engineer - Real-Time Systems', 'embedded'],
    ['Technical Solutions Engineer', 'solutions-engineer'],
    ['Enterprise Account Executive', 'sales-marketing'],
    ['Business Development Representative', 'sales-marketing'],
    ['Software Engineer, Marketing Technology', 'software-engineer'],
    ['Customer Success Manager', 'customer-support'],
    ['AI Trainer - Python', 'ai-data'],
    ['Senior Product Designer', 'designer'],
    ['Payroll Specialist', 'business'],
    ['Mechanical Engineer', 'other-engineering'],
    ['Desenvolvedor Front-end Pleno', 'frontend'],
    ['Lead Generation Specialist', 'sales-marketing'],
  ];
  for (const [title, expected, categories] of cases)
    assert.equal(classifyRole({ title, categories }), expected, title);
  // A non-tech title is not turned into engineering by a broad category; sprayed tags are ignored.
  assert.equal(
    classifyRole({ title: 'Account Executive', categories: ['Software Engineering'] }),
    'sales-marketing',
  );
  assert.equal(
    classifyRole({
      title: 'Senior Associate People Team',
      tags: ['design', 'hr', 'dev', 'golang', 'c', 'admin', 'ops'],
    }),
    undefined,
  );
  assert.equal(isTechRole('backend'), true);
  assert.equal(isTechRole('sales-marketing'), false);
  assert.equal(isTechRole(undefined), false);
});

test('display tags: taxonomy labels first, junk and near-duplicates dropped', () => {
  assert.deepEqual(
    displayTags(
      ['go', 'kubernetes'],
      [
        'Remote',
        'exec',
        'dev',
        'digital nomad',
        'senior',
        'golang',
        'devops',
        'DevOps and Sysadmin',
        'Customer Cluster Finance',
        'SAP/ERP Consulting',
        'blockchain',
        'Blockchain',
        'api',
      ],
    ),
    ['Go', 'Kubernetes', 'api'],
  );
});
