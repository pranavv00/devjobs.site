import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findCompanyPage, hubRegistry } from '@/shared/hubs';
import { prerenderEveryHub } from '@/shared/hub-config';
import { CompanyHub } from '@/components/hubs/CompanyHub';
import { hubMetadata } from '@/components/hubs/hub-meta';

// Every company with a live developer listing has a page; indexable ones (3+ roles) are prerendered.
export const revalidate = 3600;
export const dynamicParams = true;
export function generateStaticParams() {
  // Company pages render on demand by default (see hub-config.ts#prerenderEveryHub).
  if (!prerenderEveryHub()) return [];
  return hubRegistry()
    .companies.filter((page) => page.indexable)
    .map((page) => ({ slug: page.company!.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findCompanyPage((await params).slug);
  if (!page) notFound();
  return hubMetadata(page);
}

export default async function CompanyPage({ params }: Props) {
  const page = findCompanyPage((await params).slug);
  if (!page) notFound();
  return <CompanyHub page={page} />;
}
