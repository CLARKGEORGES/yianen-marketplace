import { Breadcrumb, ErrorState } from '@yianen/ui';
import { apiGet, ApiUnavailable, searchQuery } from '@/lib/server-api';
import type { Brand, SearchResult } from '@/lib/types';
import { ProductResults } from './product-results';

type SP = Record<string, string | string[] | undefined>;

/** Page de liste rendue côté serveur (indexable) : recherche, catégorie, marque, boutique. */
export async function Listing({ title, intro, crumbs, sp, scope }: { title: string; intro?: React.ReactNode; crumbs: { label: string; href?: string }[]; sp: SP; scope: Record<string, string> }) {
  let result: SearchResult | null = null;
  let brands: Brand[] = [];
  try {
    [result, brands] = await Promise.all([apiGet<SearchResult>(`/public/products?${searchQuery(sp, scope)}`, 60), apiGet<Brand[]>('/public/brands', 600).then((b) => b ?? [])]);
  } catch (e) {
    if (!(e instanceof ApiUnavailable)) throw e;
  }
  return (
    <div className="flex flex-col gap-5">
      <Breadcrumb items={[{ label: 'Accueil', href: '/' }, ...crumbs]} />
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-primary-900 sm:text-3xl">{title}</h1>
        {intro}
      </header>
      {result ? <ProductResults result={result} brandNames={Object.fromEntries(brands.map((b) => [b.slug, b.name]))} />
        : <ErrorState title="Recherche momentanément indisponible" description="Nos équipes sont prévenues. Réessayez dans quelques instants." />}
    </div>
  );
}
