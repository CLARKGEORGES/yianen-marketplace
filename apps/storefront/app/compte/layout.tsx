import type { Metadata } from 'next';
import Link from 'next/link';
import { RequireAuth } from '@/components/require-auth';

export const metadata: Metadata = { title: 'Mon compte', robots: { index: false, follow: false } };

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <div className="grid gap-6 md:grid-cols-[13rem_1fr] print:block">
        <nav aria-label="Mon compte" className="print:hidden">
          <ul className="flex gap-2 overflow-x-auto md:flex-col">
            {[['/compte', 'Mon profil'], ['/compte/commandes', 'Mes commandes'], ['/compte/adresses', 'Mes adresses'], ['/compte/litiges', 'Mes litiges']].map(([href, label]) => (
              <li key={href}><Link href={href!} className="inline-flex h-10 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium hover:bg-subtle">{label}</Link></li>
            ))}
          </ul>
        </nav>
        <div>{children}</div>
      </div>
    </RequireAuth>
  );
}
