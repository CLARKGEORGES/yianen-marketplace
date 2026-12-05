'use client';
import { ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Checkbox, Label, toast } from '@yianen/ui';
import { errorMessage, Field, fieldErrors, SelectField, Section, TextareaField, uploadPresigned, useAuth, useResource } from '@yianen/web';
import type { Brand, CategoryNode, Product } from '@/lib/types';

interface VariantDraft { id?: string; sku: string; options: string; price: string; compareAtPrice: string; weightKg: string; lengthCm: string; widthCm: string; heightCm: string; isFragile: boolean; isActive: boolean }
const emptyVariant = (): VariantDraft => ({ sku: '', options: '', price: '', compareAtPrice: '', weightKg: '', lengthCm: '', widthCm: '', heightCm: '', isFragile: false, isActive: true });

/** « Taille: M, Couleur: Bleu » ↔ { Taille: 'M', Couleur: 'Bleu' } */
const parseOptions = (s: string) => Object.fromEntries(s.split(',').map((p) => p.split(':').map((x) => x.trim())).filter((p) => p.length === 2 && p[0] && p[1]) as [string, string][]);
const formatOptions = (o: Record<string, string> | null) => (o ? Object.entries(o).map(([k, v]) => `${k}: ${v}`).join(', ') : '');
const flatten = (nodes: CategoryNode[], depth = 0): { value: string; label: string }[] =>
  nodes.flatMap((n) => [{ value: n.id, label: `${'— '.repeat(depth)}${n.name}` }, ...flatten(n.children, depth + 1)]);

/** Création ou modification d'un produit : fiche, photos (envoi direct au stockage), variantes avec dimensions de colis. */
export function ProductForm({ product, onSaved }: { product?: Product; onSaved: (id: string) => Promise<void> | void }) {
  const { api } = useAuth();
  const categories = useResource<CategoryNode[]>('/public/categories');
  const brands = useResource<Brand[]>('/public/brands');
  const [images, setImages] = useState<{ key: string; url: string | null }[]>(product?.images.map((i) => ({ key: i.key, url: i.url })) ?? []);
  const [variants, setVariants] = useState<VariantDraft[]>(product?.variants.map((v) => ({
    id: v.id, sku: v.sku, options: formatOptions(v.optionValues), price: v.price, compareAtPrice: v.compareAtPrice ?? '', weightKg: v.weightKg, lengthCm: v.lengthCm,
    widthCm: v.widthCm, heightCm: v.heightCm, isFragile: v.isFragile, isActive: v.isActive,
  })) ?? [emptyVariant()]);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const addImage = async (file: File) => {
    setUploading(true);
    try {
      const r = await api<{ key: string; upload: { url: string; fields: Record<string, string> } }>('/seller/uploads', { method: 'POST', body: { purpose: 'PRODUCT_IMAGE' } });
      await uploadPresigned(r.upload, file);
      setImages((l) => [...l, { key: r.key, url: URL.createObjectURL(file) }]);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  };
  const setVariant = (i: number, patch: Partial<VariantDraft>) => setVariants((l) => l.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      title: String(f.get('title') ?? '').trim(),
      description: String(f.get('description') ?? '').trim() ? String(f.get('description')).split(/\n{2,}/).map((p) => `<p>${p.replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('') : undefined,
      categoryId: String(f.get('categoryId') ?? ''),
      brandId: f.get('brandId') ? String(f.get('brandId')) : null,
      attributes: product?.attributes ?? [],
      images: images.map((i) => ({ key: i.key })),
      variants: variants.map((v) => ({
        id: v.id, sku: v.sku.trim(), optionValues: v.options.trim() ? parseOptions(v.options) : undefined, price: v.price.trim(), compareAtPrice: v.compareAtPrice.trim() || null,
        weightKg: v.weightKg.trim(), lengthCm: v.lengthCm.trim(), widthCm: v.widthCm.trim(), heightCm: v.heightCm.trim(), isFragile: v.isFragile, isActive: v.isActive,
      })),
    };
    setPending(true); setError(null); setErrors({});
    try {
      const saved = await api<{ id: string; status: string }>(product ? `/seller/products/${product.id}` : '/seller/products', { method: product ? 'PUT' : 'POST', body });
      toast.success(product && saved.status === 'PENDING_REVIEW' && product.status !== 'PENDING_REVIEW' ? 'Modifications enregistrées : le produit repasse en modération' : 'Produit enregistré');
      await onSaved(saved.id);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };

  const descriptionText = product?.description ? product.description.replace(/<br\s*\/?>/g, '\n').replace(/<\/p>\s*<p>/g, '\n\n').replace(/<[^>]+>/g, '') : '';
  return (
    <form onSubmit={submit} className="flex flex-col gap-8">
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field name="title" label="Titre" required minLength={5} maxLength={250} defaultValue={product?.title} error={errors.title} /></div>
        <SelectField name="categoryId" label="Catégorie" required placeholder="Choisir…" defaultValue={product?.category.id ?? ''} options={flatten(categories.data ?? [])} error={errors.categoryId} />
        <SelectField name="brandId" label="Marque (facultatif)" placeholder="Sans marque" defaultValue={product?.brand?.id ?? ''} options={(brands.data ?? []).map((b) => ({ value: b.id, label: b.name }))} error={errors.brandId} />
        <div className="sm:col-span-2"><TextareaField name="description" label="Description" rows={6} defaultValue={descriptionText} hint="Paragraphes séparés par une ligne vide. Pas de coordonnées personnelles." error={errors.description} /></div>
      </Card>

      <Section title="Photos" description="JPEG, PNG ou WebP, 800 × 800 px minimum, 10 photos maximum. La première est la photo principale.">
        <div className="flex flex-wrap gap-3">
          {images.map((img, i) => (
            <div key={img.key} className="relative">
              {img.url ? <img src={img.url} alt={`Photo ${i + 1}`} className="size-28 rounded-[var(--radius-md)] border border-line object-cover" /> : <span className="flex size-28 items-center justify-center rounded border text-xs">Photo {i + 1}</span>}
              <button type="button" onClick={() => setImages((l) => l.filter((x) => x.key !== img.key))} aria-label={`Retirer la photo ${i + 1}`}
                className="absolute -right-2 -top-2 flex size-7 cursor-pointer items-center justify-center rounded-full bg-danger text-white"><X className="size-4" aria-hidden /></button>
            </div>
          ))}
          {images.length < 10 ? (
            <label className={`flex size-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border border-dashed border-line-strong text-xs text-muted hover:bg-subtle ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
              <ImagePlus className="size-6" aria-hidden />{uploading ? 'Envoi…' : 'Ajouter'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Ajouter une photo" disabled={uploading} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void addImage(file); }} />
            </label>
          ) : null}
        </div>
        {errors.images ? <p className="text-sm text-danger">{errors.images}</p> : null}
      </Section>

      <Section title="Variantes" description="Prix en FCFA. Poids et dimensions du colis : ils servent au calcul des frais de livraison."
        actions={<Button variant="secondary" size="sm" onClick={() => setVariants((l) => [...l, emptyVariant()])} disabled={variants.length >= 50}><Plus aria-hidden />Ajouter une variante</Button>}>
        {variants.map((v, i) => (
          <Card key={v.id ?? `new-${i}`} className="grid gap-3 p-4 sm:grid-cols-4">
            <p className="text-sm font-bold sm:col-span-4">Variante {i + 1}</p>
            <Field label="SKU" required value={v.sku} onChange={(e) => setVariant(i, { sku: e.target.value })} error={errors[`variants.${i}.sku`]} />
            <Field label="Options (ex. Taille: M)" value={v.options} onChange={(e) => setVariant(i, { options: e.target.value })} />
            <Field label="Prix (FCFA)" required inputMode="numeric" value={v.price} onChange={(e) => setVariant(i, { price: e.target.value })} error={errors[`variants.${i}.price`]} />
            <Field label="Prix barré (facultatif)" inputMode="numeric" value={v.compareAtPrice} onChange={(e) => setVariant(i, { compareAtPrice: e.target.value })} error={errors[`variants.${i}.compareAtPrice`]} />
            <Field label="Poids (kg)" required inputMode="decimal" value={v.weightKg} onChange={(e) => setVariant(i, { weightKg: e.target.value })} error={errors[`variants.${i}.weightKg`]} />
            <Field label="Longueur (cm)" required inputMode="decimal" value={v.lengthCm} onChange={(e) => setVariant(i, { lengthCm: e.target.value })} error={errors[`variants.${i}.lengthCm`]} />
            <Field label="Largeur (cm)" required inputMode="decimal" value={v.widthCm} onChange={(e) => setVariant(i, { widthCm: e.target.value })} error={errors[`variants.${i}.widthCm`]} />
            <Field label="Hauteur (cm)" required inputMode="decimal" value={v.heightCm} onChange={(e) => setVariant(i, { heightCm: e.target.value })} error={errors[`variants.${i}.heightCm`]} />
            <div className="flex flex-wrap items-center gap-6 sm:col-span-4">
              <span className="flex items-center gap-2"><Checkbox id={`fragile-${i}`} checked={v.isFragile} onCheckedChange={(c) => setVariant(i, { isFragile: c === true })} /><Label htmlFor={`fragile-${i}`}>Fragile</Label></span>
              <span className="flex items-center gap-2"><Checkbox id={`active-${i}`} checked={v.isActive} onCheckedChange={(c) => setVariant(i, { isActive: c === true })} /><Label htmlFor={`active-${i}`}>En vente</Label></span>
              {!v.id && variants.length > 1 ? <Button variant="ghost" size="sm" onClick={() => setVariants((l) => l.filter((_, j) => j !== i))}><Trash2 aria-hidden />Retirer</Button> : null}
            </div>
          </Card>
        ))}
        {errors.variants ? <p className="text-sm text-danger">{errors.variants}</p> : null}
      </Section>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div><Button type="submit" size="lg" loading={pending}>{product ? 'Enregistrer les modifications' : 'Créer le produit (brouillon)'}</Button></div>
    </form>
  );
}
