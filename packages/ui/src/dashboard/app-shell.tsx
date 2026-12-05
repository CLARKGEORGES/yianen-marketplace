'use client';
import { LogOut, Menu as MenuIcon, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Logo } from '../brand/logo';
import { Dialog, DialogContent, DialogTitle } from '../primitives/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../primitives/dropdown-menu';
import { UiLink } from '../lib/link';
import { cn } from '../lib/cn';

export interface ShellNavItem { label: string; href: string; icon: LucideIcon; badge?: number }
export interface ShellNavSection { title?: string; items: ShellNavItem[] }

/** Élément actif = lien le plus spécifique correspondant à la page (évite que « /admin » reste actif sur « /admin/vendeurs »). */
export function resolveActiveHref(sections: ShellNavSection[], current: string): string | null {
  const matches = sections.flatMap((s) => s.items.map((i) => i.href)).filter((h) => current === h || current.startsWith(h.endsWith('/') ? h : `${h}/`));
  return matches.sort((a, b) => b.length - a.length)[0] ?? null;
}

function Nav({ sections, activeHref, onNavigate }: { sections: ShellNavSection[]; activeHref: string; onNavigate?: () => void }) {
  const activeItem = resolveActiveHref(sections, activeHref);
  return (
    <nav aria-label="Navigation principale" className="flex flex-col gap-5 p-3">
      {sections.map((s, i) => (
        <div key={s.title ?? i}>
          {s.title ? <p className="mb-1 px-3 text-[0.68rem] font-bold uppercase tracking-wider text-primary-300">{s.title}</p> : null}
          <ul className="flex flex-col gap-0.5">
            {s.items.map(({ label, href, icon: Icon, badge }) => {
              const active = href === activeItem;
              return (
                <li key={href}>
                  <UiLink href={href} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                    className={cn('flex min-h-10 items-center gap-3 rounded-[var(--radius-md)] px-3 text-sm font-medium text-primary-100 hover:bg-primary-800 hover:text-white', active && 'bg-primary-700 text-white')}>
                    <Icon className="size-4.5 shrink-0" aria-hidden />
                    <span className="flex-1">{label}</span>
                    {badge ? <span className="rounded-full bg-accent-700 px-1.5 text-xs font-bold text-white">{badge}<span className="sr-only"> en attente</span></span> : null}
                  </UiLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Gabarit des espaces vendeur et administration : barre latérale fixe (tiroir sur mobile) + barre supérieure. */
export function AppShell({ product, sections, activeHref, title, actions, user, onSignOut, children }: {
  product: string; sections: ShellNavSection[]; activeHref: string; title: string; actions?: ReactNode;
  user: { name: string; role: string }; onSignOut: () => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[16rem_1fr]">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">Aller au contenu</a>
      <div className="hidden bg-primary-950 lg:block">
        <aside className="sticky top-0 flex h-dvh flex-col overflow-y-auto">
          <div className="flex items-center gap-2 px-5 py-5"><Logo variant="inverse" /></div>
          <p className="mx-5 mb-2 rounded-[var(--radius-sm)] bg-primary-900 px-2 py-1 text-center text-xs font-semibold text-primary-200">{product}</p>
          <Nav sections={sections} activeHref={activeHref} />
        </aside>
      </div>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface/95 px-4 backdrop-blur lg:px-8">
          <button type="button" onClick={() => setOpen(true)} className="inline-flex size-11 items-center justify-center rounded-full hover:bg-subtle lg:hidden cursor-pointer" aria-label="Ouvrir la navigation">
            <MenuIcon className="size-6" aria-hidden />
          </button>
          <h1 className="flex-1 truncate text-lg font-bold">{title}</h1>
          {actions}
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2 rounded-full p-1 pr-3 hover:bg-subtle cursor-pointer">
              <span aria-hidden className="flex size-9 items-center justify-center rounded-full bg-primary-100 text-sm font-bold text-primary-800">
                {user.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}
              </span>
              <span className="sr-only sm:hidden">Mon compte</span>
              <span className="hidden text-left text-sm leading-tight sm:block"><span className="block font-semibold">{user.name}</span><span className="text-xs text-muted">{user.role}</span></span>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>{user.role}</DropdownMenuLabel>
              <DropdownMenuItem destructive onSelect={onSignOut}><LogOut aria-hidden />Se déconnecter</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main id="contenu" className="flex-1 p-4 lg:p-8">{children}</main>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="left" className="bg-primary-950 text-white [&>button]:text-primary-100 [&>button:hover]:bg-primary-800" aria-describedby={undefined}>
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <div className="px-5 py-5"><Logo variant="inverse" /></div>
          <div className="overflow-y-auto"><Nav sections={sections} activeHref={activeHref} onNavigate={() => setOpen(false)} /></div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
