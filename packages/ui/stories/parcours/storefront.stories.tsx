import type { Meta, StoryObj } from '@storybook/react-vite';
import { BadgeCheck, MapPin, ShieldCheck, Store, Truck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import {
  Breadcrumb, Button, CartLine, CartSellerGroup, CartSummary, CategoryTiles, EmptyState, FilterPanel, FilterSheet, HeroBanner, Label, Pagination,
  Price, ProductGrid, QuantityStepper, Rating, Select, SortSelect, Tabs, TabsContent, TabsList, TabsTrigger, emptyFilters, toast,
  type CartLineData, type ProductFilters, type SortKey,
} from '../../src';
import { placeholder, products, slides, tiles } from '../fixtures';
import { addToCart, StorefrontLayout } from './shared';

const meta: Meta = { title: 'Parcours/Site marchand', parameters: { layout: 'fullscreen' } };
export default meta;

export const Accueil: StoryObj = {
  render: () => (
    <StorefrontLayout>
      <div className="flex flex-col gap-10">
        <h1 className="sr-only">YIANEN Marketplace — accueil</h1>
        <HeroBanner slides={slides} />
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[[Truck, 'Livraison suivie', 'Abidjan et intérieur du pays'], [ShieldCheck, 'Paiement sécurisé', 'Mobile Money, carte ou espèces'], [BadgeCheck, 'Vendeurs vérifiés', 'Chaque boutique est validée'], [Undo2, 'Retours simplifiés', 'Remboursement suivi']].map(([Icon, t, d]) => {
            const I = Icon as typeof Truck;
            return (
              <li key={t as string} className="flex items-start gap-3 rounded-[var(--radius-lg)] bg-surface p-4 ring-1 ring-line">
                <I className="mt-0.5 size-5 shrink-0 text-primary-700" aria-hidden /><span><span className="block text-sm font-bold">{t as string}</span><span className="text-xs text-muted">{d as string}</span></span>
              </li>
            );
          })}
        </ul>
        <section aria-labelledby="cat-title" className="flex flex-col gap-3">
          <h2 id="cat-title" className="text-xl font-extrabold">Parcourir les catégories</h2>
          <CategoryTiles categories={tiles} />
        </section>
        <section aria-labelledby="flash-title" className="flex flex-col gap-3">
          <div className="flex items-end justify-between rounded-t-[var(--radius-lg)] bg-accent-700 px-4 py-3 text-white">
            <h2 id="flash-title" className="text-lg font-extrabold">Promotions de la semaine</h2>
            <a href="#promos" className="text-sm font-semibold underline-offset-4 hover:underline">Tout voir</a>
          </div>
          <ProductGrid products={products.filter((p) => p.compareAtPrice || p.isNew)} onAddToCart={addToCart} onToggleFavorite={() => {}} />
        </section>
        <section aria-labelledby="best-title" className="flex flex-col gap-3">
          <h2 id="best-title" className="text-xl font-extrabold">Meilleures ventes</h2>
          <ProductGrid products={products.slice(0, 10)} onAddToCart={addToCart} onToggleFavorite={() => {}} />
        </section>
        <section className="flex flex-col items-start gap-3 rounded-[var(--radius-xl)] bg-primary-900 p-8 text-white sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-2xl font-extrabold">Vous vendez ? Rejoignez YIANEN.</h2><p className="text-primary-100">Inscription libre, collecte chez vous, reversement 48 h après livraison.</p></div>
          <Button size="lg" className="bg-white text-primary-800 hover:bg-primary-50" onClick={() => toast('Ouverture de l’inscription vendeur')}><Store aria-hidden />Devenir vendeur</Button>
        </section>
      </div>
    </StorefrontLayout>
  ),
};

const options = { priceFloor: 0, priceCeiling: 150000, priceStep: 1000, brands: [{ slug: 'uniwax', name: 'Uniwax', count: 42 }, { slug: 'woodin', name: 'Woodin', count: 17 }, { slug: 'artisans', name: 'Artisans locaux', count: 88 }] };

export const ResultatsRecherche: StoryObj = {
  name: 'Résultats de recherche',
  render: () => {
    const [filters, setFilters] = useState<ProductFilters>(emptyFilters(options));
    const [sort, setSort] = useState<SortKey>('relevance');
    const [page, setPage] = useState(1);
    const [status, setStatus] = useState<'loading' | 'success'>('success');
    const reload = () => { setStatus('loading'); setTimeout(() => setStatus('success'), 800); };
    return (
      <StorefrontLayout>
        <div className="flex flex-col gap-4">
          <Breadcrumb items={[{ label: 'Accueil', href: '#' }, { label: 'Recherche' }]} />
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h1 className="text-2xl font-extrabold">Résultats pour « pagne »</h1><p className="text-sm text-muted" aria-live="polite">147 produits</p></div>
            <div className="flex items-center gap-2">
              <div className="lg:hidden"><FilterSheet value={filters} options={options} resultCount={147} onApply={(f) => { setFilters(f); reload(); }} /></div>
              <SortSelect value={sort} onChange={(s) => { setSort(s); reload(); }} />
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
            <aside aria-label="Filtres" className="hidden self-start rounded-[var(--radius-lg)] bg-surface p-5 ring-1 ring-line lg:block">
              <FilterPanel value={filters} options={options} onApply={(f) => { setFilters(f); reload(); }} />
            </aside>
            <div className="flex flex-col gap-6">
              <ProductGrid className="lg:grid-cols-3 xl:grid-cols-4" headingLevel={2} status={status} skeletonCount={8} products={[...products.slice(0, 8)]} onAddToCart={addToCart} onToggleFavorite={() => {}} />
              <Pagination page={page} totalPages={8} onPageChange={(p) => { setPage(p); reload(); }} />
            </div>
          </div>
        </div>
      </StorefrontLayout>
    );
  },
};

export const FicheProduit: StoryObj = {
  name: 'Fiche produit',
  render: () => {
    const p = products[0]!;
    const images = [p.imageUrl, placeholder('Détail', 28, 'bag'), placeholder('Porté', 20, 'shirt')];
    const [img, setImg] = useState(0);
    const [qty, setQty] = useState(1);
    const [commune, setCommune] = useState('Cocody');
    const [adding, setAdding] = useState(false);
    const zone = ['Cocody', 'Yopougon', 'Marcory'].includes(commune) ? 'Z1 · Abidjan' : commune === 'Bingerville' ? 'Z2 · Grand Abidjan' : 'Z3 · Intérieur';
    return (
      <StorefrontLayout>
        <div className="flex flex-col gap-6">
          <Breadcrumb items={[{ label: 'Accueil', href: '#' }, { label: 'Mode & pagnes', href: '#' }, { label: p.title }]} />
          <div className="grid gap-8 lg:grid-cols-2">
            <div className="flex flex-col gap-3">
              <img src={images[img]} alt={`${p.title} — photo ${img + 1}`} className="aspect-square w-full rounded-[var(--radius-xl)] object-cover" />
              <div className="flex gap-2" role="group" aria-label="Photos du produit">
                {images.map((src, i) => (
                  <button key={i} type="button" onClick={() => setImg(i)} aria-label={`Afficher la photo ${i + 1}`} aria-pressed={img === i}
                    className="size-20 overflow-hidden rounded-[var(--radius-md)] ring-2 ring-transparent aria-pressed:ring-primary-700 cursor-pointer"><img src={src} alt="" className="size-full object-cover" /></button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-4">
              <a href="#boutique" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary-700 hover:underline"><Store className="size-4" aria-hidden />{p.storeName} · vendeur vérifié</a>
              <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{p.title}</h1>
              <Rating value={p.rating!} count={p.reviewCount} size="md" />
              <Price amount={p.price} compareAt={p.compareAtPrice} size="lg" />
              <p className="text-sm font-semibold text-success">En stock · 14 disponibles</p>
              <div className="flex flex-col gap-1.5"><Label htmlFor="taille">Longueur</Label><Select id="taille" defaultValue="6"><option value="3">3 yards</option><option value="6">6 yards</option><option value="12">12 yards</option></Select></div>
              <div className="flex flex-wrap items-center gap-3">
                <QuantityStepper value={qty} onChange={setQty} max={14} />
                <Button size="lg" className="flex-1" loading={adding} onClick={async () => { setAdding(true); await addToCart(); setAdding(false); }}>Ajouter au panier</Button>
              </div>
              <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] bg-surface p-4 ring-1 ring-line">
                <div className="flex items-center gap-2"><MapPin className="size-4 text-primary-700" aria-hidden /><Label htmlFor="commune">Livrer à</Label></div>
                <Select id="commune" value={commune} onChange={(e) => setCommune(e.target.value)}>
                  {['Cocody', 'Yopougon', 'Marcory', 'Bingerville', 'Bouaké', 'San-Pédro'].map((c) => <option key={c}>{c}</option>)}
                </Select>
                <p className="text-sm text-ink-soft" aria-live="polite">Zone {zone} — frais calculés au panier selon le poids et le nombre de colis.</p>
              </div>
            </div>
          </div>
          <Tabs defaultValue="desc">
            <TabsList><TabsTrigger value="desc">Description</TabsTrigger><TabsTrigger value="avis">Avis ({p.reviewCount})</TabsTrigger><TabsTrigger value="livraison">Livraison et retours</TabsTrigger></TabsList>
            <TabsContent value="desc" className="max-w-3xl text-sm leading-relaxed text-ink-soft">Pagne wax 100 % coton, impression double face, motif hirondelles. Idéal pour tenues de cérémonie.</TabsContent>
            <TabsContent value="avis" className="text-sm">Les avis vérifiés (achats livrés) apparaissent ici.</TabsContent>
            <TabsContent value="livraison" className="text-sm">Collecte chez le vendeur, contrôle au centre YIANEN, livraison avec code de confirmation.</TabsContent>
          </Tabs>
          <section aria-labelledby="sim" className="flex flex-col gap-3">
            <h2 id="sim" className="text-xl font-extrabold">Vous aimerez aussi</h2>
            <ProductGrid products={products.slice(4, 9)} onAddToCart={addToCart} />
          </section>
        </div>
      </StorefrontLayout>
    );
  },
};

export const Panier: StoryObj = {
  render: () => {
    const initial: (CartLineData & { store: string })[] = [
      { id: 'a', store: 'Maison Adjoua', title: products[0]!.title, href: '#', imageUrl: products[0]!.imageUrl, options: '6 yards', unitPrice: '15000', quantity: 2, maxQuantity: 14 },
      { id: 'b', store: 'Maison Adjoua', title: products[8]!.title, href: '#', imageUrl: products[8]!.imageUrl, options: 'Taille M', unitPrice: '21000', quantity: 1, maxQuantity: 1 },
      { id: 'c', store: 'Karité de Korhogo', title: products[2]!.title, href: '#', imageUrl: products[2]!.imageUrl, unitPrice: '3500', quantity: 3, maxQuantity: 40 },
    ];
    const [lines, setLines] = useState(initial);
    const wait = () => new Promise((r) => setTimeout(r, 400));
    const subtotal = lines.reduce((s, l) => s + Number(l.unitPrice) * l.quantity, 0);
    const stores = [...new Set(lines.map((l) => l.store))];
    return (
      <StorefrontLayout cartCount={lines.reduce((s, l) => s + l.quantity, 0)}>
        <h1 className="mb-6 text-2xl font-extrabold">Mon panier</h1>
        {lines.length === 0 ? (
          <EmptyState title="Votre panier est vide" description="Les articles ajoutés apparaîtront ici." action={<Button onClick={() => setLines(initial)}>Continuer mes achats</Button>} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted">Votre commande sera préparée par {stores.length} vendeurs et livrée par YIANEN, regroupée lorsque c’est possible.</p>
              {stores.map((s) => (
                <CartSellerGroup key={s} storeName={s}>
                  {lines.filter((l) => l.store === s).map((l) => (
                    <CartLine key={l.id} line={l}
                      onQuantityChange={async (id, q) => { await wait(); setLines((ls) => ls.map((x) => (x.id === id ? { ...x, quantity: q } : x))); }}
                      onRemove={async (id) => { await wait(); setLines((ls) => ls.filter((x) => x.id !== id)); toast('Article retiré'); }} />
                  ))}
                </CartSellerGroup>
              ))}
            </div>
            <div className="lg:sticky lg:top-40 lg:self-start">
              <CartSummary subtotal={String(subtotal)} discount="0" delivery={null} total={String(subtotal)} onCheckout={() => toast('Étape suivante : adresse et paiement')}
                note="Paiement Orange Money, MTN MoMo, Wave, carte ou espèces à la livraison." />
            </div>
          </div>
        )}
      </StorefrontLayout>
    );
  },
};
