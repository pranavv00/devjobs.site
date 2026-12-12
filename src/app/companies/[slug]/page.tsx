import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findCompanyPage, hubRegistry } from '@/shared/hubs';
import { prerenderFullCatalog } from '@/shared/hub-config';
import { CompanyHub } from '@/components/hubs/CompanyHub';
import { hubMetadata } from '@/components/hubs/hub-meta';

// Companies with one or two roles also have public pages.
export const revalidate = 3600;
export const dynamicParams = true;
export function generateStaticParams() {
  if (!prerenderFullCatalog()) return [];
  return hubRegistry().companies.map((page) => ({ slug: page.company!.slug }));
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
