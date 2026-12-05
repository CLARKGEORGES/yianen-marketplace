import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <h1 className="text-2xl font-bold text-primary-900">Page introuvable</h1>
      <p className="text-ink-soft">Le produit ou la page demandée n’existe pas ou n’est plus disponible.</p>
      <Link href="/" className="inline-flex h-11 items-center rounded-lg bg-primary-700 px-4 font-semibold text-white hover:bg-primary-800">Retour à l’accueil</Link>
    </div>
  );
}
