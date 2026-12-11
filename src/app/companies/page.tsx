import { hubRegistry, type HubPage } from '@/shared/hubs';
import { count, longDate, monthYear, plural, shortDate } from '@/shared/hub-format';
import { COMPANY_INDEX_MIN_JOBS } from '@/shared/hub-config';
import { pageMetadata } from '@/lib/metadata';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section } from '@/components/ui/Section';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { JsonLd, LetterIndex, MethodNote, Refreshed, letterId } from '@/components/hubs/HubParts';
import { hubSchema, withFeed } from '@/components/hubs/hub-meta';
import styles from '@/components/hubs/hubs.module.css';

export const revalidate = 3600;

function copy() {
  const registry = hubRegistry();
  const listed = registry.companies.filter((page) => page.indexable);
  const answer = `${count(registry.companies.length)} companies have at least one live remote developer listing as of ${longDate(registry.snapshotAt)}; ${count(listed.length)} of them have ${COMPANY_INDEX_MIN_JOBS} or more open roles and are listed A–Z below.`;
  const description = `${count(registry.companies.length)} companies hiring remote developers as of ${shortDate(registry.snapshotAt)}. ${count(listed.length)} have ${COMPANY_INDEX_MIN_JOBS}+ open roles.`;
  return { registry, listed, answer, description };
}

export function generateMetadata() {
  const { registry, description } = copy();
  return withFeed(
    pageMetadata({
      title: `Companies Hiring Remote Developers: ${count(registry.companies.length)} (${monthYear(registry.snapshotAt)})`,
      description,
      path: '/companies',
    }),
  );
}

const letterOf = (name: string) => {
  const first = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
};

export default function CompaniesPage() {
  const { registry, listed, answer, description } = copy();
  const crumbs = [{ name: 'Home', href: '/' }, { name: 'Companies' }];
  const link = (page: HubPage) => ({
    href: page.path,
    label: page.company!.name,
    count: page.count,
    countLabel: 'open roles',
  });
  const byLetter = new Map<string, HubPage[]>();
  for (const page of [...listed].sort((a, b) =>
    a.company!.name.localeCompare(b.company!.name, 'en', { sensitivity: 'base' }),
  )) {
    const letter = letterOf(page.company!.name);
    byLetter.set(letter, [...(byLetter.get(letter) ?? []), page]);
  }
  const letters = [...byLetter.keys()].sort((a, b) =>
    a === '#' ? 1 : b === '#' ? -1 : a < b ? -1 : 1,
  );
  const small = registry.companies.length - listed.length;
  return (
    <div className="container" data-hub-page="companies">
      <JsonLd
        data={hubSchema({
          name: 'Companies hiring remote developers',
          description,
          path: '/companies',
          dateModified: registry.newest,
          breadcrumbs: crumbs,
        })}
      />
      <PageHeader
        breadcrumbs={crumbs}
        label="Companies"
        meta={<Refreshed at={registry.snapshotAt} />}
        title="Companies hiring remote developers"
        lede={<span data-direct-answer="">{answer}</span>}
      >
        <StatGrid
          compact
          items={[
            { value: count(registry.companies.length), label: 'Companies with a live listing' },
            {
              value: count(listed.length),
              label: `With ${COMPANY_INDEX_MIN_JOBS} or more open roles`,
            },
            {
              value: count(registry.companies[0]?.count ?? 0),
              label: 'Most open roles at one company',
              note: registry.companies[0]?.company!.name,
            },
          ]}
        />
      </PageHeader>
      <Section id="top" title="Hiring the most" kicker="By open developer roles">
        <LinkGrid items={listed.slice(0, 24).map(link)} minColumn="15rem" countLabel="open roles" />
      </Section>
      <Section
        id="a-z"
        title="A–Z"
        description={`${count(listed.length)} companies with ${COMPANY_INDEX_MIN_JOBS} or more open roles. The other ${plural(small, 'company', 'companies')} with one or two roles are linked from their listings.`}
      >
        <LetterIndex letters={letters} label="Companies by letter" />
        {letters.map((letter) => (
          <div key={letter} id={letterId(letter)} className={styles.letter}>
            <h3 className={styles.letterTitle}>{letter === '#' ? 'Other' : letter}</h3>
            <LinkGrid
              items={byLetter.get(letter)!.map(link)}
              minColumn="clamp(10rem, 30vw, 15rem)"
              countLabel="open roles"
            />
          </div>
        ))}
      </Section>
      <Section id="method" title="About these pages" split>
        <MethodNote>
          <p>
            Company pages summarise a company’s own live developer listings: counts, pay where it is
            published, locations and sources. Names are merged across job boards when they differ
            only in case, punctuation or a legal suffix. We publish no descriptions or ratings.
          </p>
        </MethodNote>
      </Section>
    </div>
  );
}
