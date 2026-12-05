import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import {
  CategoryTiles, FilterPanel, HeroBanner, OrderStatusBadge, ProductCard, ProductGrid, SearchBar, SUB_ORDER_STATUS, emptyFilters, toast, type ProductFilters,
} from '../src';
import { fakeSuggestions, products, slides, tiles } from './fixtures';

const meta: Meta = { title: 'Commerce/Composants' };
export default meta;

const addToCart = async (id: string) => {
  await new Promise((r) => setTimeout(r, 700));
  toast.success(`« ${products.find((p) => p.id === id)?.title} » ajouté au panier`);
};

export const CartesProduit: StoryObj = {
  render: () => (
    <div className="grid max-w-4xl grid-cols-2 gap-4 md:grid-cols-4">
      {[products[0]!, products[1]!, products[3]!, products[2]!].map((p) => (
        <ProductCard key={p.id} product={p} onAddToCart={addToCart} onToggleFavorite={(_, next) => { toast(next ? 'Ajouté aux favoris' : 'Retiré des favoris'); }} />
      ))}
    </div>
  ),
};

export const GrilleEtats: StoryObj = {
  name: 'Grille — chargement, vide, erreur',
  render: () => {
    const [status, setStatus] = useState<'loading' | 'error' | 'success'>('loading');
    const [empty, setEmpty] = useState(false);
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="État de démonstration">
          {(['loading', 'success', 'error'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={status === s && !empty} onClick={() => { setStatus(s); setEmpty(false); }} className="rounded-full border border-line-strong px-3 py-1 text-sm aria-pressed:bg-primary-700 aria-pressed:text-white">{s}</button>
          ))}
          <button type="button" aria-pressed={empty} onClick={() => { setStatus('success'); setEmpty(true); }} className="rounded-full border border-line-strong px-3 py-1 text-sm aria-pressed:bg-primary-700 aria-pressed:text-white">vide</button>
        </div>
        <ProductGrid products={empty ? [] : products.slice(0, 5)} status={status} onAddToCart={addToCart} onRetry={() => setStatus('success')} skeletonCount={5} headingLevel={2} />
      </div>
    );
  },
};

export const Recherche: StoryObj = {
  render: () => (
    <div className="max-w-2xl">
      <SearchBar fetchSuggestions={fakeSuggestions} onSearch={(q) => toast(`Recherche : ${q}`)} onSelect={(s) => toast(`Ouverture : ${s.label}`)} />
      <p className="mt-2 text-sm text-muted">Tapez « pagne » ou « karité » puis utilisez ↑ ↓ Entrée.</p>
    </div>
  ),
};

export const Banniere: StoryObj = { render: () => <HeroBanner slides={slides} /> };
export const Categories: StoryObj = { render: () => <CategoryTiles categories={tiles} /> };

export const Filtres: StoryObj = {
  render: () => {
    const options = { priceFloor: 0, priceCeiling: 150000, priceStep: 1000, brands: [{ slug: 'uniwax', name: 'Uniwax', count: 42 }, { slug: 'woodin', name: 'Woodin', count: 17 }, { slug: 'artisan', name: 'Artisans locaux', count: 88 }] };
    const [value, setValue] = useState<ProductFilters>(emptyFilters(options));
    return <div className="max-w-xs"><FilterPanel value={value} options={options} onApply={(f) => { setValue(f); toast.success('Filtres appliqués'); }} /></div>;
  },
};

export const StatutsCommande: StoryObj = {
  render: () => <div className="flex max-w-3xl flex-wrap gap-2">{Object.keys(SUB_ORDER_STATUS).map((s) => <OrderStatusBadge key={s} status={s} />)}</div>,
};
