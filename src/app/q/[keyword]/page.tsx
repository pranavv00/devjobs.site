import { notFound, permanentRedirect } from 'next/navigation';
import { CATEGORIES } from '@/shared/seo';
import { legacyCategoryTarget } from '@/shared/hubs';

// Legacy category pages permanently redirect (308) to their registry equivalent, mapped by rule
// (legacyCategoryTarget), not by a table of destinations. Unknown slugs stay 404.
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ keyword: string }> };
export default async function LegacyCategory({ params }: Props) {
  const { keyword } = await params;
  const category = CATEGORIES.find((c) => c.slug === keyword);
  if (!category) notFound();
  permanentRedirect(legacyCategoryTarget(category.query));
}
