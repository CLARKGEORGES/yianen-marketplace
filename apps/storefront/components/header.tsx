'use client';
import { useRouter } from 'next/navigation';
import { SearchBar, SiteHeader, type NavCategory, type SearchSuggestion } from '@yianen/ui';
import { useAuth } from '@/lib/auth';
import { useCart } from '@/lib/cart';

export function Header({ categories, announcement }: { categories: NavCategory[]; announcement: string }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { cart } = useCart();
  const fetchSuggestions = async (q: string, signal: AbortSignal): Promise<SearchSuggestion[]> => {
    const res = await fetch(`/v1/public/search/suggest?q=${encodeURIComponent(q)}`, { signal });
    return res.ok ? ((await res.json()) as SearchSuggestion[]) : [];
  };
  return (
    <SiteHeader
      announcement={announcement}
      categories={categories}
      cartCount={cart.itemsCount}
      user={user ? { firstName: user.firstName ?? 'client' } : null}
      onSignIn={() => router.push('/connexion')}
      onSignOut={async () => { await logout(); router.push('/'); }}
      accountLinks={{ home: '/', cart: '/panier', orders: '/compte/commandes', profile: '/compte' }}
      search={<SearchBar fetchSuggestions={fetchSuggestions} onSearch={(q) => router.push(`/recherche?q=${encodeURIComponent(q)}`)} onSelect={(s) => router.push(s.href)} />}
    />
  );
}
