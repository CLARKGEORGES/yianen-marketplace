import { useState, type ReactNode } from 'react';
import { SearchBar, SiteFooter, SiteHeader, toast } from '../../src';
import { categories, contact, fakeSuggestions, footerColumns } from '../fixtures';

/** Gabarit du site marchand utilisé par les maquettes de parcours. */
export function StorefrontLayout({ children, cartCount = 3, signedIn = true }: { children: ReactNode; cartCount?: number; signedIn?: boolean }) {
  const [user, setUser] = useState(signedIn ? { firstName: 'Aya' } : null);
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <SiteHeader
        search={<SearchBar fetchSuggestions={fakeSuggestions} onSearch={(q) => toast(`Recherche : ${q}`)} onSelect={(s) => toast(`Ouverture : ${s.label}`)} />}
        categories={categories} cartCount={cartCount} user={user}
        onSignIn={() => { setUser({ firstName: 'Aya' }); toast.success('Connexion réussie'); }}
        onSignOut={() => { setUser(null); toast('Vous êtes déconnecté'); }}
        accountLinks={{ orders: '#commandes', favorites: '#favoris', profile: '#profil', cart: '#panier', home: '#accueil' }}
      />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
      <SiteFooter columns={footerColumns} contact={contact} year={2026} />
    </div>
  );
}

export const addToCart = async () => {
  await new Promise((r) => setTimeout(r, 600));
  toast.success('Produit ajouté au panier');
};
