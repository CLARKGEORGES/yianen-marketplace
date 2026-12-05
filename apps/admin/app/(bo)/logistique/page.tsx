'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@yianen/ui';
import { RequirePermission } from '@/components/admin-shell';
import { Couriers } from '@/components/logistics/couriers';
import { Hub } from '@/components/logistics/hub';
import { Packing } from '@/components/logistics/packing';
import { Pickups } from '@/components/logistics/pickups';
import { Routes } from '@/components/logistics/routes';
import { Shipments } from '@/components/logistics/shipments';
import { useAuth } from '@yianen/web';

const TABS = ['collectes', 'hub', 'emballage', 'envois', 'tournees', 'livreurs'] as const;

function Logistics() {
  const sp = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const tab = TABS.find((t) => t === sp.get('onglet')) ?? 'collectes';
  return (
    <Tabs value={tab} onValueChange={(v) => router.replace(`/logistique?onglet=${v}`)}>
      <TabsList>
        <TabsTrigger value="collectes">Collectes</TabsTrigger>
        <TabsTrigger value="hub">Hub et contrôle</TabsTrigger>
        <TabsTrigger value="emballage">Emballage</TabsTrigger>
        <TabsTrigger value="envois">Envois</TabsTrigger>
        <TabsTrigger value="tournees">Tournées</TabsTrigger>
        {can('couriers:manage') ? <TabsTrigger value="livreurs">Livreurs et hubs</TabsTrigger> : null}
      </TabsList>
      <TabsContent value="collectes" className="pt-6"><Pickups /></TabsContent>
      <TabsContent value="hub" className="pt-6"><Hub /></TabsContent>
      <TabsContent value="emballage" className="pt-6"><Packing /></TabsContent>
      <TabsContent value="envois" className="pt-6"><Shipments /></TabsContent>
      <TabsContent value="tournees" className="pt-6"><Routes /></TabsContent>
      {can('couriers:manage') ? <TabsContent value="livreurs" className="pt-6"><Couriers /></TabsContent> : null}
    </Tabs>
  );
}

export default function Page() {
  return <RequirePermission perm="logistics:operate"><Suspense><Logistics /></Suspense></RequirePermission>;
}
