import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { LayoutDashboard, Wallet } from 'lucide-react';
import { z } from 'zod';
import { AppShell, Button, DataTable, Input, StatCard, resolveActiveHref, type Column } from '../src';
import { Form, FormField, useZodForm } from '../src/forms';

type Row = { id: string; seller: string; amount: string };
const cols: Column<Row>[] = [
  { key: 'seller', header: 'Vendeur', cell: (r) => r.seller, sortable: true },
  { key: 'amount', header: 'Montant', cell: (r) => r.amount, align: 'right' },
];

describe('DataTable', () => {
  it('tri contrôlé et aria-sort', async () => {
    const onSort = jest.fn();
    const { rerender } = render(<DataTable caption="Reversements" columns={cols} rows={[{ id: '1', seller: 'A', amount: '10' }]} rowKey={(r) => r.id} onSortChange={onSort} />);
    await userEvent.click(screen.getByRole('button', { name: 'Vendeur' }));
    expect(onSort).toHaveBeenCalledWith({ key: 'seller', direction: 'asc' });
    rerender(<DataTable caption="Reversements" columns={cols} rows={[]} rowKey={(r) => r.id} sort={{ key: 'seller', direction: 'asc' }} onSortChange={onSort} />);
    expect(screen.getByRole('columnheader', { name: /Vendeur/ })).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(screen.getByRole('button', { name: 'Vendeur' }));
    expect(onSort).toHaveBeenLastCalledWith({ key: 'seller', direction: 'desc' });
    expect(screen.getByText('Aucun élément')).toBeInTheDocument();
  });
  it('erreur avec relance', async () => {
    const onRetry = jest.fn();
    render(<DataTable caption="x" columns={cols} rows={[]} rowKey={(r) => r.id} status="error" onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

const schema = z.object({ shopName: z.string().trim().min(3, 'Au moins 3 caractères') });
function ShopForm({ onSubmit }: { onSubmit: (v: z.output<typeof schema>) => void }) {
  const form = useZodForm(schema, { shopName: '' });
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <FormField name="shopName" label="Nom de la boutique" description="Visible par les clients"><Input /></FormField>
        <Button type="submit">Enregistrer</Button>
      </form>
    </Form>
  );
}

describe('Formulaires (react-hook-form + Zod)', () => {
  it('erreur reliée au champ, puis soumission valide', async () => {
    const onSubmit = jest.fn();
    render(<ShopForm onSubmit={onSubmit} />);
    const input = screen.getByLabelText('Nom de la boutique');
    await userEvent.type(input, 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Au moins 3 caractères');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id);
    await userEvent.type(input, 'c  ');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ shopName: 'abc' }, expect.anything()));
  });
});

describe('accessibilité (axe) — espaces vendeur / admin', () => {
  it('gabarit, indicateurs, tableau, formulaire', async () => {
    const { container } = render(
      <AppShell product="Espace vendeur" activeHref="/finances" title="Finances" user={{ name: 'Awa Koné', role: 'Vendeuse' }} onSignOut={() => {}}
        sections={[{ items: [{ label: 'Tableau de bord', href: '/', icon: LayoutDashboard }, { label: 'Finances', href: '/finances', icon: Wallet, badge: 2 }] }]}>
        <StatCard label="Solde disponible" value="125 000 FCFA" deltaPercent={12.5} icon={Wallet} />
        <DataTable caption="Reversements" columns={cols} rows={[{ id: '1', seller: 'A', amount: '10' }]} rowKey={(r) => r.id} page={1} totalPages={3} onPageChange={() => {}} />
        <ShopForm onSubmit={() => {}} />
      </AppShell>,
    );
    expect(screen.getByRole('link', { name: /Finances/ })).toHaveAttribute('aria-current', 'page');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Navigation latérale', () => {
  it('active le lien le plus spécifique', () => {
    const sections = [{ items: [{ label: 'Accueil', href: '/admin', icon: LayoutDashboard }, { label: 'Vendeurs', href: '/admin/vendeurs', icon: Wallet }] }];
    expect(resolveActiveHref(sections, '/admin/vendeurs/42')).toBe('/admin/vendeurs');
    expect(resolveActiveHref(sections, '/admin')).toBe('/admin');
    expect(resolveActiveHref(sections, '/administration')).toBeNull();
  });
});
