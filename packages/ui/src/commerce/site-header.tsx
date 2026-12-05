'use client';
import { ChevronDown, Heart, LogOut, Menu as MenuIcon, Package, ShoppingCart, Truck, User } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Logo } from '../brand/logo';
import { Dialog, DialogContent, DialogTitle } from '../primitives/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../primitives/dropdown-menu';
import { UiLink } from '../lib/link';
import { cn } from '../lib/cn';

export interface NavCategory { id: string; name: string; href: string; children?: { id: string; name: string; href: string }[] }
export interface HeaderUser { firstName: string }

/** En-tête du site marchand : logo, recherche, compte, panier ; menu catégories en tiroir sur mobile. */
export function SiteHeader({ search, categories, cartCount, user, onSignIn, onSignOut, accountLinks, announcement = 'Livraison partout en Côte d’Ivoire · Paiement Mobile Money ou à la livraison' }: {
  search: ReactNode;
  categories: NavCategory[];
  cartCount: number;
  user: HeaderUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
  accountLinks: { orders: string; favorites?: string; profile: string; cart: string; home: string };
  announcement?: string;
}) {
  const [drawer, setDrawer] = useState(false);
  const iconBtn = 'relative inline-flex size-11 items-center justify-center rounded-full text-ink hover:bg-subtle cursor-pointer';
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
      <p className="hidden bg-primary-900 px-4 py-1.5 text-center text-xs font-medium text-primary-50 sm:block">
        <Truck className="mr-1.5 inline size-3.5" aria-hidden />{announcement}
      </p>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-2 lg:flex-nowrap lg:gap-6 lg:py-3">
        <button type="button" className={cn(iconBtn, 'lg:hidden')} onClick={() => setDrawer(true)} aria-label="Ouvrir le menu des catégories">
          <MenuIcon className="size-6" aria-hidden />
        </button>
        <UiLink href={accountLinks.home} className="mr-auto lg:mr-0"><Logo /><span className="sr-only"> – accueil</span></UiLink>
        <div className="order-last w-full lg:order-none lg:flex-1">{search}</div>
        <div className="flex items-center gap-1">
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold hover:bg-subtle cursor-pointer">
                <User className="size-5" aria-hidden /><span className="hidden sm:inline">Bonjour, {user.firstName}</span><span className="sr-only sm:hidden">Mon compte</span><ChevronDown className="size-4" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Mon compte</DropdownMenuLabel>
                <DropdownMenuItem asChild><UiLink href={accountLinks.orders}><Package aria-hidden />Mes commandes</UiLink></DropdownMenuItem>
                {accountLinks.favorites ? <DropdownMenuItem asChild><UiLink href={accountLinks.favorites}><Heart aria-hidden />Mes favoris</UiLink></DropdownMenuItem> : null}
                <DropdownMenuItem asChild><UiLink href={accountLinks.profile}><User aria-hidden />Mon profil</UiLink></DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={onSignOut}><LogOut aria-hidden />Se déconnecter</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <button type="button" onClick={onSignIn} className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold hover:bg-subtle cursor-pointer">
              <User className="size-5" aria-hidden /><span className="hidden sm:inline">Se connecter</span><span className="sr-only sm:hidden">Se connecter</span>
            </button>
          )}
          <UiLink href={accountLinks.cart} className={iconBtn} aria-label={`Panier, ${cartCount} article${cartCount > 1 ? 's' : ''}`}>
            <ShoppingCart className="size-6" aria-hidden />
            {cartCount > 0 ? (
              <span aria-hidden className="absolute right-0.5 top-0.5 flex min-w-5 items-center justify-center rounded-full bg-accent-700 px-1 text-[0.68rem] font-bold text-white">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            ) : null}
          </UiLink>
        </div>
      </div>
      <nav aria-label="Catégories" className="hidden border-t border-line lg:block">
        <ul className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4">
          {categories.map((c) => (
            <li key={c.id}><UiLink href={c.href} className="inline-flex h-10 items-center whitespace-nowrap px-3 text-sm font-medium text-ink-soft hover:text-primary-700">{c.name}</UiLink></li>
          ))}
        </ul>
      </nav>
      <Dialog open={drawer} onOpenChange={setDrawer}>
        <DialogContent side="left" aria-describedby={undefined}>
          <div className="border-b border-line p-4 pr-14"><DialogTitle className="sr-only">Catégories</DialogTitle><Logo /></div>
          <nav aria-label="Catégories" className="flex-1 overflow-y-auto p-2">
            <ul>
              {categories.map((c) => (
                <li key={c.id}>
                  <UiLink href={c.href} onClick={() => setDrawer(false)} className="flex min-h-12 items-center rounded-[var(--radius-md)] px-3 font-semibold hover:bg-subtle">{c.name}</UiLink>
                  {c.children?.length ? (
                    <ul className="mb-2 ml-3 border-l border-line pl-2">
                      {c.children.map((s) => (
                        <li key={s.id}><UiLink href={s.href} onClick={() => setDrawer(false)} className="flex min-h-10 items-center rounded-[var(--radius-sm)] px-3 text-sm text-ink-soft hover:bg-subtle">{s.name}</UiLink></li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </nav>
        </DialogContent>
      </Dialog>
    </header>
  );
}
