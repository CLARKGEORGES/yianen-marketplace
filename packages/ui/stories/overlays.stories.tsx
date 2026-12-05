import type { Meta, StoryObj } from '@storybook/react-vite';
import { CheckCircle2, Copy, Eye, MoreHorizontal, PauseCircle } from 'lucide-react';
import { useState } from 'react';
import {
  Button, ConfirmDialog, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, toast, Tooltip,
} from '../src';

const meta: Meta = { title: 'Primitives/Fenêtres et menus' };
export default meta;

export const Modales: StoryObj = {
  render: () => {
    const [confirm, setConfirm] = useState(false);
    return (
      <div className="flex flex-wrap gap-3">
        <Dialog>
          <DialogTrigger asChild><Button>Ouvrir une modale</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Adresse de livraison</DialogTitle><DialogDescription>Commune, quartier et repère aident le livreur.</DialogDescription></DialogHeader>
            <DialogBody><p className="text-sm">Cocody Angré, 8e tranche — près de la pharmacie.</p></DialogBody>
            <DialogFooter><Button onClick={() => toast.success('Adresse enregistrée')}>Enregistrer</Button></DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog>
          <DialogTrigger asChild><Button variant="secondary">Tiroir latéral (mobile)</Button></DialogTrigger>
          <DialogContent side="right">
            <DialogHeader><DialogTitle>Détails du colis</DialogTitle><DialogDescription>YN-2611-000123-A</DialogDescription></DialogHeader>
            <DialogBody><p className="text-sm">Collecté chez le vendeur, en route vers le centre YIANEN.</p></DialogBody>
          </DialogContent>
        </Dialog>
        <Button variant="danger" onClick={() => setConfirm(true)}>Suspendre un vendeur</Button>
        <ConfirmDialog open={confirm} onOpenChange={setConfirm} destructive title="Suspendre « Tech Plateau » ?"
          description="Ses produits seront masqués. Les commandes en cours restent honorées et ses reversements sont gelés."
          confirmLabel="Suspendre" onConfirm={async () => { await new Promise((r) => setTimeout(r, 1200)); toast.success('Vendeur suspendu'); }} />
      </div>
    );
  },
};

export const MenusEtInfobulles: StoryObj = {
  render: () => (
    <div className="flex gap-6">
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="secondary" size="icon" aria-label="Actions sur la commande"><MoreHorizontal aria-hidden /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Commande YN-2611-000123</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => toast('Ouverture du détail')}><Eye aria-hidden />Voir le détail</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => toast.success('Numéro copié')}><Copy aria-hidden />Copier le numéro</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => toast.success('Sous-commande acceptée')}><CheckCircle2 aria-hidden />Accepter</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={() => toast.error('Mise en attente')}><PauseCircle aria-hidden />Mettre en attente</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip content="Montant net après commission YIANEN"><Button variant="ghost" onClick={() => toast('Aide')}>Net vendeur ?</Button></Tooltip>
    </div>
  ),
};
