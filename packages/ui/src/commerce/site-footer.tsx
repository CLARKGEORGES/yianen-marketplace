import { Logo } from '../brand/logo';
import { UiLink } from '../lib/link';

export interface FooterColumn { title: string; links: { label: string; href: string }[] }

/** Moyens de paiement présentés en texte (pas de logos de marques tierces). */
const PAYMENTS = ['Orange Money', 'MTN Mobile Money', 'Wave', 'Visa', 'Mastercard', 'Espèces à la livraison'];

export function SiteFooter({ columns, contact, year = new Date().getFullYear() }: {
  columns: FooterColumn[]; contact: { phone: string; email: string; hours: string }; year?: number;
}) {
  return (
    <footer className="mt-16 bg-primary-950 text-primary-100">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-5">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Logo variant="inverse" />
          <p className="max-w-sm text-sm text-primary-200">La marketplace des vendeurs de Côte d’Ivoire. Livraison organisée par YIANEN, du vendeur jusqu’à votre porte.</p>
          <address className="flex flex-col gap-1 text-sm not-italic text-primary-100">
            {/* Coordonnées affichées seulement si elles sont renseignées : jamais de lien vide */}
            {contact.phone ? <a href={`tel:${contact.phone.replace(/\s/g, '')}`} className="hover:text-white">{contact.phone}</a> : null}
            {contact.email ? <a href={`mailto:${contact.email}`} className="hover:text-white">{contact.email}</a> : null}
            {contact.hours ? <span className="text-primary-300">{contact.hours}</span> : null}
          </address>
        </div>
        {columns.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-white">{col.title}</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {col.links.map((l) => <li key={l.href}><UiLink href={l.href} className="hover:text-white hover:underline">{l.label}</UiLink></li>)}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-primary-800">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 text-xs text-primary-300 sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} YIANEN MARKETPLACE · Abidjan, Côte d’Ivoire · Prix en FCFA</p>
          <ul aria-label="Moyens de paiement acceptés" className="flex flex-wrap gap-1.5">
            {PAYMENTS.map((p) => <li key={p} className="rounded-full border border-primary-700 px-2.5 py-1 text-primary-100">{p}</li>)}
          </ul>
        </div>
      </div>
    </footer>
  );
}
