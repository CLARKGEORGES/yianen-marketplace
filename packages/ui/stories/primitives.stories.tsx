import type { Meta, StoryObj } from '@storybook/react-vite';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import {
  Alert, Badge, Breadcrumb, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, EmptyState, ErrorState, Input, Label,
  Pagination, RadioGroup, RadioGroupItem, Select, Skeleton, Spinner, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, toast,
} from '../src';
import { Form, FormField, useZodForm } from '../src/forms';
import { ciPhoneLike } from './phone';

const meta: Meta = { title: 'Primitives/Éléments de base' };
export default meta;

export const Boutons: StoryObj = {
  render: () => {
    const [loading, setLoading] = useState(false);
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => toast.success('Action principale exécutée')}>Principal</Button>
          <Button variant="accent" onClick={() => toast('Offre ajoutée')}>Accent</Button>
          <Button variant="secondary" onClick={() => toast('Export lancé')}><Download aria-hidden />Secondaire</Button>
          <Button variant="ghost" onClick={() => toast('Fantôme')}>Fantôme</Button>
          <Button variant="danger" onClick={() => toast.error('Suppression simulée')}><Trash2 aria-hidden />Supprimer</Button>
          <Button variant="link" onClick={() => toast('Lien')}>Lien</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => toast('Petit')}>Petit</Button>
          <Button onClick={() => toast('Moyen')}>Moyen (44 px)</Button>
          <Button size="lg" onClick={() => toast('Grand')}>Grand</Button>
          <Button size="icon" aria-label="Ajouter" onClick={() => toast('Ajout')}><Plus aria-hidden /></Button>
          <Button loading={loading} onClick={() => { setLoading(true); setTimeout(() => { setLoading(false); toast.success('Paiement initialisé'); }, 1500); }}>
            Payer 18 500 FCFA
          </Button>
          <Button disabled>Désactivé</Button>
        </div>
      </div>
    );
  },
};

const shopSchema = z.object({
  shopName: z.string().trim().min(3, 'Au moins 3 caractères'),
  phone: z.string().refine(ciPhoneLike, 'Numéro ivoirien invalide (10 chiffres : 01, 05, 07…)'),
  city: z.string().min(1, 'Choisissez une commune'),
  description: z.string().max(300, '300 caractères maximum').optional(),
});

export const Formulaires: StoryObj = {
  render: () => {
    const form = useZodForm(shopSchema, { shopName: '', phone: '', city: '', description: '' });
    return (
      <Card className="max-w-lg">
        <CardHeader><CardTitle>Ma boutique</CardTitle><CardDescription>Validation en direct, messages d’erreur reliés aux champs.</CardDescription></CardHeader>
        <CardContent>
          <Form {...form}>
            <form className="flex flex-col gap-4" noValidate onSubmit={form.handleSubmit((v) => toast.success(`Boutique « ${v.shopName} » enregistrée`))}>
              <FormField name="shopName" label="Nom de la boutique"><Input autoComplete="organization" /></FormField>
              <FormField name="phone" label="Téléphone" description="Format : 07 07 12 34 56"><Input type="tel" inputMode="tel" autoComplete="tel" /></FormField>
              <FormField name="city" label="Commune">
                <Select><option value="">Choisir…</option><option>Cocody</option><option>Yopougon</option><option>Marcory</option></Select>
              </FormField>
              <FormField name="description" label="Description"><Textarea /></FormField>
              <Button type="submit" loading={form.formState.isSubmitting}>Enregistrer</Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    );
  },
};

export const Choix: StoryObj = {
  render: () => (
    <div className="flex max-w-md flex-col gap-5">
      <div className="flex items-center gap-3"><Checkbox id="cgv" /><Label htmlFor="cgv" className="font-normal">J’accepte les conditions générales de vente</Label></div>
      <RadioGroup defaultValue="om" aria-label="Moyen de paiement">
        {[['om', 'Orange Money'], ['momo', 'MTN Mobile Money'], ['wave', 'Wave'], ['cod', 'Espèces à la livraison']].map(([v, l]) => (
          <div key={v} className="flex items-center gap-3"><RadioGroupItem value={v!} id={`p-${v}`} /><Label htmlFor={`p-${v}`} className="font-normal">{l}</Label></div>
        ))}
      </RadioGroup>
      <div className="flex items-center gap-3"><Switch id="vac" /><Label htmlFor="vac" className="font-normal">Mode vacances (boutique masquée)</Label></div>
    </div>
  ),
};

export const RetoursVisuels: StoryObj = {
  name: 'Alertes, états, chargement',
  render: () => (
    <div className="grid max-w-4xl gap-4 md:grid-cols-2">
      <Alert tone="info" title="Paiement en attente">Validez la transaction sur votre téléphone (Orange Money).</Alert>
      <Alert tone="success" title="Commande confirmée">Vous recevrez un SMS à chaque étape de la livraison.</Alert>
      <Alert tone="warning" title="Fonds bloqués : 12 500 FCFA">Un retour est en cours sur la commande YN-2611-000123.</Alert>
      <Alert tone="danger" title="Paiement refusé">Le solde Mobile Money est insuffisant.</Alert>
      <EmptyState title="Votre panier est vide" description="Parcourez les catégories pour trouver votre bonheur." action={<Button onClick={() => toast('Retour à l’accueil')}>Continuer mes achats</Button>} />
      <ErrorState onRetry={() => toast('Nouvelle tentative…')} />
      <Card className="flex flex-col gap-3 p-5" role="status" aria-busy="true" aria-label="Chargement de la commande">
        <Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" />
      </Card>
      <div className="flex flex-wrap items-center gap-2">
        <Spinner />
        {(['neutral', 'primary', 'accent', 'success', 'warning', 'danger', 'info'] as const).map((t) => <Badge key={t} tone={t}>{t}</Badge>)}
      </div>
    </div>
  ),
};

export const Navigation: StoryObj = {
  render: () => {
    const [page, setPage] = useState(6);
    return (
      <div className="flex max-w-3xl flex-col gap-6">
        <Breadcrumb items={[{ label: 'Accueil', href: '#' }, { label: 'Mode & pagnes', href: '#' }, { label: 'Pagne wax 6 yards' }]} />
        <Tabs defaultValue="desc">
          <TabsList><TabsTrigger value="desc">Description</TabsTrigger><TabsTrigger value="spec">Caractéristiques</TabsTrigger><TabsTrigger value="avis">Avis (128)</TabsTrigger></TabsList>
          <TabsContent value="desc">Pagne 100 % coton, 6 yards, motif hirondelles.</TabsContent>
          <TabsContent value="spec">Longueur : 5,5 m · Largeur : 1,15 m.</TabsContent>
          <TabsContent value="avis">Les avis apparaissent ici.</TabsContent>
        </Tabs>
        <Pagination page={page} totalPages={20} onPageChange={setPage} />
      </div>
    );
  },
};
