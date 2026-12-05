import { UiLink } from '../lib/link';
import { cn } from '../lib/cn';

export interface CategoryTile { id: string; name: string; href: string; imageUrl: string }

/** Raccourcis catégories : défilement horizontal sur mobile, grille sur grand écran. */
export function CategoryTiles({ categories, className }: { categories: CategoryTile[]; className?: string }) {
  return (
    <ul className={cn('-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:grid lg:grid-cols-8 lg:overflow-visible lg:px-0', className)}>
      {categories.map((c) => (
        <li key={c.id} className="w-24 shrink-0 snap-start lg:w-auto">
          <UiLink href={c.href} className="group flex flex-col items-center gap-2 rounded-[var(--radius-lg)] p-2 text-center hover:bg-surface">
            <span className="flex size-20 items-center justify-center overflow-hidden rounded-full bg-primary-50 ring-1 ring-line group-hover:ring-primary-300">
              <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
            </span>
            <span className="line-clamp-2 text-xs font-semibold text-ink">{c.name}</span>
          </UiLink>
        </li>
      ))}
    </ul>
  );
}
