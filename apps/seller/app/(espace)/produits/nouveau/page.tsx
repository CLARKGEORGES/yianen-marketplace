'use client';
import { useRouter } from 'next/navigation';
import { Alert } from '@yianen/ui';
import { ProductForm } from '@/components/product-form';

export default function Page() {
  const router = useRouter();
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Alert tone="info">Le produit est créé en brouillon. Fixez ensuite le stock puis soumettez-le à la modération : il sera en ligne après validation.</Alert>
      <ProductForm onSaved={(id) => router.push(`/produits/${id}`)} />
    </div>
  );
}
