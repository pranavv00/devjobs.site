import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, detectSeniority, qualityScore } from '../src/shared/signals';
import { bestCompanyName, companyKey } from '../src/shared/companies';
import { assignDuplicateGroups, markDuplicates } from '../src/shared/duplicates';
import { normalizeJobs } from '../src/shared/data';

test('seniority: source level, then title, then years of experience', () => {
  const cases: [Parameters<typeof detectSeniority>[0], string][] = [
    [{ title: 'Senior React engineer', sourceLevel: 'Mid-level' }, 'mid'],
    [{ title: 'Developer', sourceLevel: 'Entry-Level, Junior' }, 'junior'],
    [{ title: 'Developer', sourceLevel: 'Midweight' }, 'mid'],
    [{ title: 'Developer', sourceLevel: 'Director' }, 'lead'],
    [{ title: 'Developer', sourceLevel: 'Any' }, ''],
    [{ title: 'Senior Staff Security Engineer' }, 'lead'],
    [{ title: 'Mobile Developer - SR (Vaga afirmativa para Mulheres)' }, 'senior'],
    [{ title: 'Desenvolvedor Front-end Pleno' }, 'mid'],
    [{ title: 'Engenheiro de Dados Sênior' }, 'senior'],
    [{ title: 'Software Engineer II (Mobile Developer - Android/Kotlin)' }, 'mid'],
    [{ title: 'Software Engineer III | Framework' }, 'senior'],
    [{ title: 'Werkstudent Softwareentwicklung' }, 'intern'],
    [{ title: 'Graduate Software Engineer' }, 'junior'],
    [
      {
        title: 'Backend Engineer',
        description: 'You have 5+ years of professional experience with Go.',
      },
      'senior',
    ],
    [
      { title: 'Backend Engineer', description: 'Requirements: 2-3 years of experience in PHP.' },
      'mid',
    ],
    [{ title: 'Backend Engineer', description: '1+ year of hands-on experience.' }, 'junior'],
    [
      { title: 'Backend Engineer', description: 'We have 25 years of experience serving clients.' },
      '',
    ],
  ];
  for (const [input, expected] of cases)
    assert.equal(detectSeniority(input), expected, input.title);
});

test('language: flags clearly non-English postings only', () => {
  const pt =
    'Engenheiro(a) de Dados & IA Sênior. Estamos em busca de uma pessoa Engenheira de Dados Sênior para atuar na construção e evolução de soluções de dados de alta relevância, contribuindo diretamente para a arquitetura, confiabilidade e escalabilidade da plataforma. Você terá experiência com pipelines e com a nossa equipe.';
  const de =
    'Wir suchen eine Entwicklerin oder einen Entwickler für unser Team. Du arbeitest mit uns an der Plattform und bist für die Weiterentwicklung der Systeme verantwortlich. Bei uns erwartet dich ein Team, das auf Augenhöhe zusammenarbeitet und die Zukunft mit dir gestaltet.';
  const es =
    'Buscamos un desarrollador para nuestro equipo. Trabajarás con las tecnologías más modernas y serás parte de una empresa que crece. Ofrecemos un ambiente de trabajo flexible y la posibilidad de crecer con nosotros en el área de tecnología de la empresa.';
  const en =
    'We are looking for a Senior Engineer to join our team. You will build the platform with us and own the services that power our product for customers in the US and Europe.';
  assert.equal(detectLanguage(pt), 'pt');
  assert.equal(detectLanguage(de), 'de');
  assert.equal(detectLanguage(es), 'es');
  assert.equal(detectLanguage(en), 'en');
  assert.equal(detectLanguage('Senior Go Engineer'), 'en', 'too little text is not flagged');
  assert.equal(detectLanguage(`${en} ${en} Wir suchen dich.`), 'en', 'bilingual stays English');
});

test('quality is deterministic, bounded and rewards complete, honest listings', () => {
  const full = {
    tech: true,
    english: true,
    structuredPay: true,
    salaryText: true,
    logo: true,
    knownEligibility: true,
    descriptionLength: 3000,
    skills: 3,
    seniority: true,
    published: true,
  };
  assert.equal(qualityScore(full), 100);
  const none = Object.fromEntries(
    Object.entries(full).map(([k, v]) => [k, typeof v === 'number' ? 0 : false]),
  ) as typeof full;
  assert.equal(qualityScore(none), 0);
  assert.equal(qualityScore({ ...none, salaryText: true }), 8);
  assert.ok(qualityScore({ ...full, tech: false }) < qualityScore(full));
});

test('company identity is case, accent, punctuation and legal-suffix insensitive', () => {
  assert.equal(companyKey('Bjak'), companyKey('BJAK'));
  assert.equal(companyKey('  Example & Co., Inc. '), 'example');
  assert.equal(
    companyKey('Commencis (Commencis Teknoloji A.Ş.)'),
    'commencis-commencis-teknoloji-a-s',
  );
  assert.equal(companyKey('Mozilla Corporation'), 'mozilla');
  assert.notEqual(companyKey('Acme'), companyKey('Acme Labs'));
  assert.match(companyKey('株式会社'), /^company-[0-9a-f]{8}$/);
  assert.equal(bestCompanyName(['BJAK', 'Bjak', 'Bjak', 'BJAK', 'Bjak']), 'Bjak');
  assert.equal(bestCompanyName(['GITLAB', 'GitLab']), 'GitLab');
});

const NOW = Date.parse('2026-10-21T12:00:00Z');
const base = {
  title: 'Senior Backend Engineer',
  company: 'Canonical',
  posted_at: '2026-10-20T10:00:00Z',
  description: 'Build Go services.',
  location: 'Europe',
};
test('cross-source duplicates group only on identical company, title and eligibility', () => {
  const jobs = normalizeJobs(
    [
      {
        ...base,
        url: 'https://himalayas.app/a',
        source: 'Himalayas',
        company_logo: 'https://x/logo.png',
      },
      { ...base, url: 'https://jobicy.com/a', source: 'Jobicy', company: 'CANONICAL' },
      // Same title for another region is a separate opening.
      { ...base, url: 'https://jobicy.com/b', source: 'Jobicy', location: 'Americas' },
      {
        ...base,
        url: 'https://weworkremotely.com/b',
        source: 'WeWorkRemotely',
        location: 'Americas',
      },
      { ...base, url: 'https://weworkremotely.com/c', source: 'WeWorkRemotely', location: 'Asia' },
      // Same source twice: possibly two requisitions, left alone.
      { ...base, url: 'https://remoteok.com/1', source: 'RemoteOK', location: 'Asia' },
      { ...base, url: 'https://remoteok.com/2', source: 'RemoteOK', location: 'Asia' },
    ],
    NOW,
  );
  const bySource = (source: string, location = 'Europe') =>
    jobs.find((job) => job.source === source && job.location === location)!;
  const himalayas = bySource('Himalayas'),
    jobicy = bySource('Jobicy');
  assert.ok(himalayas.dupGroup && himalayas.dupGroup === jobicy.dupGroup);
  // Jobicy is syndicatable, so it is preferred over Himalayas even though Himalayas has a logo.
  assert.equal(jobicy.dupRank, 0);
  assert.notEqual(bySource('Jobicy', 'Americas').dupGroup, himalayas.dupGroup);
  assert.equal(
    bySource('Jobicy', 'Americas').dupGroup,
    bySource('WeWorkRemotely', 'Americas').dupGroup,
  );
  assert.equal(jobs.filter((job) => job.source === 'RemoteOK' && job.dupGroup).length, 0);

  const live = markDuplicates(jobs.map((job) => ({ ...job })));
  const primary = live.find((job) => job.slug === jobicy.slug)!;
  assert.deepEqual(primary.alsoListedOn, ['Himalayas']);
  assert.equal(live.find((job) => job.slug === himalayas.slug)!.duplicateOf, jobicy.slug);
  // When the primary expires, the live duplicate takes over.
  const expired = markDuplicates(
    jobs.map((job) => ({ ...job, archived: job.slug === jobicy.slug })),
  );
  assert.equal(expired.find((job) => job.slug === himalayas.slug)!.duplicateOf, undefined);
  assert.equal(expired.find((job) => job.slug === jobicy.slug)!.duplicateOf, himalayas.slug);
  const report = assignDuplicateGroups(jobs.map((job) => ({ ...job })));
  assert.deepEqual(report, { groups: 2, jobs: 4, skippedSameSource: 1 });
});
