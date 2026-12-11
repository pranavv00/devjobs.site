import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findLanding, hubRegistry } from '@/shared/hubs';
import { prerenderEveryHub } from '@/shared/hub-config';
import { HubLanding } from '@/components/hubs/HubLanding';
import { hubMetadata } from '@/components/hubs/hub-meta';

// Pages come from the registry (src/shared/hub-registry.ts). Indexable pages are prerendered;
// smaller (noindex) pages render on demand; anything the registry does not list is a 404.
export const revalidate = 3600;
export const dynamicParams = true;
export function generateStaticParams() {
  const registry = hubRegistry();
  // Combination pages render on demand by default (see hub-config.ts#prerenderEveryHub).
  return [...registry.landings, ...(prerenderEveryHub() ? registry.combos : [])]
    .filter((page) => page.indexable)
    .map((page) => ({ slug: page.path.split('/').slice(2) }));
}

type Props = { params: Promise<{ slug: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findLanding((await params).slug);
  if (!page) notFound();
  return hubMetadata(page);
}

export default async function LandingPage({ params }: Props) {
  const page = findLanding((await params).slug);
  if (!page) notFound();
  return <HubLanding page={page} />;
}
