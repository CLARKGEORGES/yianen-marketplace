import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { computeDeliveryQuote, DomainError, type QuoteItem, type QuoteResult } from '@yianen/domain';
import { PrismaService } from '../infra/prisma.service';
import { SettingsService } from '../platform/settings.service';

export interface DeliveryQuoteResult extends QuoteResult {
  zoneId: bigint; zoneCode: string; rateCardId: bigint; costRateCardId: bigint | null; volumetricDivisor: number; estimatedCost: string | null;
}

/** Tarification de la livraison à partir des grilles ACTIVES à la date donnée (aucun tarif dans le code). */
@Injectable()
export class DeliveryQuoteService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService) {}

  private async activeCard(zoneId: bigint, kind: 'CUSTOMER_PRICE' | 'INTERNAL_COST', at: Date) {
    return this.prisma.client.deliveryRateCard.findFirst({
      where: { zoneId, kind, status: 'ACTIVE', validFrom: { lte: at }, OR: [{ validTo: null }, { validTo: { gt: at } }] },
      orderBy: { validFrom: 'desc' },
      include: { weightRanges: true, surcharges: { where: { isActive: true } } },
    });
  }

  async quote(locationId: bigint, items: QuoteItem[], at = new Date()): Promise<DeliveryQuoteResult> {
    const location = await this.prisma.client.deliveryLocation.findUnique({ where: { id: locationId }, include: { zone: true } });
    if (!location || !location.isServiceable || !location.zone.isActive) throw new UnprocessableEntityException({ code: 'LOCATION_NOT_SERVED', message: 'Livraison non disponible dans cette commune' });
    const card = await this.activeCard(location.zoneId, 'CUSTOMER_PRICE', at);
    if (!card) throw new ServiceUnavailableException({ code: 'DELIVERY_NOT_CONFIGURED', message: `Tarifs de livraison non configurés pour la zone ${location.zone.code}` });
    const divisor = await this.settings.require<number>('logistics.volumetric_divisor');
    const step = await this.settings.get<string | number>('logistics.weight_rounding_step_kg');
    const consolidation = (await this.settings.get<boolean>('logistics.consolidation_enabled')) ?? true;
    const globals = await this.prisma.client.deliverySurcharge.findMany({ where: { rateCardId: null, isActive: true, validFrom: { lte: at }, OR: [{ validTo: null }, { validTo: { gt: at } }] } });
    const toSurcharge = (s: (typeof globals)[number]) => ({
      code: s.code, label: s.label, lineType: s.lineType as 'PICKUP' | 'PREPARATION' | 'TRANSPORT' | 'SURCHARGE', calcType: s.calcType, value: s.value.toString(),
      appliesWhen: (s.appliesWhen ?? null) as { perSeller?: boolean; fragile?: boolean; oversize?: boolean } | null,
    });
    const ranges = (c: NonNullable<typeof card>) => c.weightRanges.map((r) => ({ minKg: r.minKg.toString(), maxKg: r.maxKg?.toString() ?? null, basePrice: r.basePrice.toString(), pricePerExtraKg: r.pricePerExtraKg.toString() }));
    const common = { items, volumetricDivisor: divisor, weightRoundingStepKg: step === null ? null : String(step), consolidationEnabled: consolidation };
    try {
      const result = computeDeliveryQuote({ ...common, weightRanges: ranges(card), surcharges: [...card.surcharges.filter((s) => s.validFrom <= at && (!s.validTo || s.validTo > at)), ...globals].map(toSurcharge) });
      const costCard = await this.activeCard(location.zoneId, 'INTERNAL_COST', at);
      const cost = costCard ? computeDeliveryQuote({ ...common, weightRanges: ranges(costCard), surcharges: costCard.surcharges.map(toSurcharge) }).total.toFixed(0) : null;
      return { ...result, zoneId: location.zoneId, zoneCode: location.zone.code, rateCardId: card.id, costRateCardId: costCard?.id ?? null, volumetricDivisor: divisor, estimatedCost: cost };
    } catch (e) {
      if (e instanceof DomainError) throw new UnprocessableEntityException({ code: e.code, message: e.message });
      throw e;
    }
  }
}
