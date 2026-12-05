import { emit, type Tx } from '@yianen/commerce';
import type { Prisma } from '@yianen/database';
import { ulid } from 'ulid';

/** Libellés de suivi visibles par le client (aucune donnée personnelle). */
export const TRACKING_LABELS: Record<string, string> = {
  PACKED: 'Colis préparé au hub YIANEN',
  ASSIGNED: 'Colis confié à un livreur',
  OUT_FOR_DELIVERY: 'En cours de livraison',
  DELIVERED: 'Livré',
  FAILED_ATTEMPT: 'Tentative de livraison infructueuse',
  RETURNING: 'Retour au hub',
  RETURNED: 'Retourné au hub',
  BACK_AT_HUB: 'De retour au hub, nouvelle tentative à planifier',
  CANCELLED: 'Envoi annulé',
};

export async function track(tx: Tx, shipment: { id: bigint; publicId: string }, code: string, actorId: bigint | null, opts: { label?: string; latitude?: number; longitude?: number; locationText?: string } = {}) {
  await tx.trackingEvent.create({
    data: {
      shipmentId: shipment.id, code, label: opts.label ?? TRACKING_LABELS[code] ?? code, actorId, occurredAt: new Date(), locationText: opts.locationText ?? null,
      latitude: opts.latitude ?? null, longitude: opts.longitude ?? null,
    },
  });
  await emit(tx, 'shipment', shipment.publicId, `shipment.${code.toLowerCase()}`);
}

/**
 * Sous-commande prête : une demande de collecte est créée chez le vendeur (adresse figée), une seule à la fois.
 * Appelée dans la même transaction que le passage « prête pour collecte ».
 */
export async function createPickupRequest(tx: Tx, subOrderId: bigint) {
  const open = await tx.pickupRequest.findFirst({ where: { subOrderId, status: { notIn: ['CANCELLED'] } } });
  if (open) return open;
  const sub = await tx.subOrder.findUniqueOrThrow({
    where: { id: subOrderId },
    include: { items: { where: { status: 'ACTIVE' } }, seller: { include: { store: { include: { pickupAddress: { include: { deliveryLocation: { include: { zone: true } } } } } } } } },
  });
  const a = sub.seller.store?.pickupAddress;
  if (!a) throw new Error(`Boutique sans adresse de collecte (vendeur ${sub.seller.publicId})`);
  const snapshot: Prisma.InputJsonValue = {
    store: sub.seller.store!.name, recipientName: a.recipientName, phone: a.phoneE164, location: a.deliveryLocation.name, zone: a.deliveryLocation.zone.code,
    street: a.street, landmark: a.landmark, latitude: a.latitude?.toString() ?? null, longitude: a.longitude?.toString() ?? null,
  };
  const p = await tx.pickupRequest.create({
    data: { publicId: ulid(), subOrderId, sellerId: sub.sellerId, pickupAddressSnapshot: snapshot, status: 'REQUESTED', items: { create: sub.items.map((i) => ({ orderItemId: i.id, qtyExpected: i.quantity })) } },
  });
  await emit(tx, 'pickup', p.publicId, 'pickup.requested', { subOrderId: sub.publicId, sellerId: sub.seller.publicId });
  return p;
}
