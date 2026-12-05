import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { useState } from 'react';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Logo, Pagination, pageWindow, Spinner } from '../src';

describe('Button', () => {
  it('en chargement : désactivé et annoncé', async () => {
    const onClick = jest.fn();
    render(<Button loading onClick={onClick}>Payer</Button>);
    const b = screen.getByRole('button', { name: 'Payer' });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });
  it('type="button" par défaut (pas de soumission involontaire)', () => {
    render(<Button>OK</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });
});

describe('Pagination', () => {
  it('fenêtre de pages', () => {
    expect(pageWindow(6, 20)).toEqual([1, 'gap', 5, 6, 7, 'gap', 20]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
  });
  it('navigation et page courante', async () => {
    const onChange = jest.fn();
    render(<Pagination page={2} totalPages={5} onPageChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
    await userEvent.click(screen.getByRole('button', { name: 'Page 5' }));
    expect(onChange.mock.calls).toEqual([[3], [5]]);
  });
  it('rien si une seule page', () => {
    const { container } = render(<Pagination page={1} totalPages={1} onPageChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

function ConfirmHarness({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(true);
  return <>{open ? null : <p>fermée</p>}<ConfirmDialog open={open} onOpenChange={setOpen} title="Approuver le reversement ?" confirmLabel="Approuver" onConfirm={onConfirm} /></>;
}

describe('ConfirmDialog', () => {
  it('reste ouverte et affiche l’erreur si l’action échoue', async () => {
    render(<ConfirmHarness onConfirm={() => Promise.reject(new Error('Solde insuffisant'))} />);
    await userEvent.click(screen.getByRole('button', { name: 'Approuver' }));
    expect(await screen.findByText('Solde insuffisant')).toBeInTheDocument();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
  it('se ferme après succès, un seul appel même en double clic', async () => {
    let resolve!: () => void;
    const onConfirm = jest.fn(() => new Promise<void>((r) => { resolve = r; }));
    render(<ConfirmHarness onConfirm={onConfirm} />);
    const btn = screen.getByRole('button', { name: 'Approuver' });
    await userEvent.click(btn);
    await userEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    resolve();
    expect(await screen.findByText('fermée')).toBeInTheDocument();
  });
});

describe('accessibilité (axe)', () => {
  it('états, alertes, badges et logo', async () => {
    const { container } = render(
      <main>
        <Logo />
        <Alert tone="warning" title="Paiement en attente">Confirmez sur votre téléphone.</Alert>
        <Badge tone="accent">-25 %</Badge>
        <Spinner />
        <EmptyState title="Panier vide" description="Ajoutez des produits." />
        <ErrorState onRetry={() => {}} />
      </main>,
    );
    expect(await axe(container)).toHaveNoViolations();
    await waitFor(() => expect(screen.getByRole('img', { name: 'YIANEN Marketplace' })).toBeInTheDocument());
  });
});
