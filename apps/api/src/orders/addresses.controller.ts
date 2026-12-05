import { Controller, Delete, Get, NotFoundException, Param, Post, Put, UnprocessableEntityException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { addressSchema, ulidSchema } from '@yianen/validation';
import { ulid } from 'ulid';
import type { z } from 'zod';
import { CurrentUser, type AuthUser } from '../access/decorators';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';

type Addr = { publicId: string; label: string | null; recipientName: string; phoneE164: string; street: string | null; landmark: string | null; isDefault: boolean;
  deliveryLocation: { id: bigint; name: string; zone: { code: string; name: string } } };
export const addressView = (a: Addr) => ({
  id: a.publicId, label: a.label, recipientName: a.recipientName, phone: a.phoneE164, street: a.street, landmark: a.landmark, isDefault: a.isDefault,
  location: { id: a.deliveryLocation.id.toString(), name: a.deliveryLocation.name }, zone: { code: a.deliveryLocation.zone.code, name: a.deliveryLocation.zone.name },
});
const MAX = 20;

@ApiTags('Mon compte — adresses')
@ApiBearerAuth()
@Controller('me/addresses')
export class AddressesController {
  constructor(private readonly prisma: PrismaService) {}

  private include = { deliveryLocation: { include: { zone: true } } } as const;

  private async location(id: string) {
    const l = await this.prisma.client.deliveryLocation.findUnique({ where: { id: BigInt(id) } });
    if (!l || !l.isServiceable) throw new UnprocessableEntityException({ code: 'LOCATION_INVALID', message: 'Commune non desservie' });
    return l;
  }

  @Get()
  @ApiOperation({ operationId: 'meAddressesList', summary: 'Mes adresses de livraison' })
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.client.address.findMany({ where: { userId: u.userId, deletedAt: null, OR: [{ label: null }, { label: { not: 'Adresse de collecte' } }] }, include: this.include, orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }] });
    return rows.map(addressView);
  }

  @Post()
  @ApiOperation({ operationId: 'meAddressCreate', summary: 'Ajouter une adresse' })
  @ApiZodBody(addressSchema)
  async create(@CurrentUser() u: AuthUser, @ZBody(addressSchema) b: z.output<typeof addressSchema>) {
    const loc = await this.location(b.locationId);
    if ((await this.prisma.client.address.count({ where: { userId: u.userId, deletedAt: null } })) >= MAX) throw new UnprocessableEntityException({ code: 'TOO_MANY_ADDRESSES', message: `${MAX} adresses maximum` });
    const first = (await this.prisma.client.address.count({ where: { userId: u.userId, deletedAt: null, OR: [{ label: null }, { label: { not: 'Adresse de collecte' } }] } })) === 0;
    const a = await this.prisma.client.$transaction(async (tx) => {
      if (b.isDefault) await tx.address.updateMany({ where: { userId: u.userId }, data: { isDefault: false } });
      return tx.address.create({ data: { publicId: ulid(), userId: u.userId, label: b.label ?? null, recipientName: b.recipientName, phoneE164: b.phone, deliveryLocationId: loc.id,
        street: b.street, landmark: b.landmark ?? null, latitude: b.latitude ?? null, longitude: b.longitude ?? null, isDefault: b.isDefault ?? first }, include: this.include });
    });
    return addressView(a);
  }

  @Put(':id')
  @ApiOperation({ operationId: 'meAddressUpdate', summary: 'Modifier une adresse' })
  @ApiZodBody(addressSchema)
  async update(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string, @ZBody(addressSchema) b: z.output<typeof addressSchema>) {
    const existing = await this.prisma.client.address.findFirst({ where: { publicId: id, userId: u.userId, deletedAt: null } });
    if (!existing) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Adresse introuvable' });
    const loc = await this.location(b.locationId);
    const a = await this.prisma.client.$transaction(async (tx) => {
      if (b.isDefault) await tx.address.updateMany({ where: { userId: u.userId }, data: { isDefault: false } });
      return tx.address.update({ where: { id: existing.id }, data: { label: b.label ?? null, recipientName: b.recipientName, phoneE164: b.phone, deliveryLocationId: loc.id,
        street: b.street, landmark: b.landmark ?? null, latitude: b.latitude ?? null, longitude: b.longitude ?? null, ...(b.isDefault !== undefined ? { isDefault: b.isDefault } : {}) }, include: this.include });
    });
    return addressView(a);
  }

  @Delete(':id')
  @ApiOperation({ operationId: 'meAddressDelete', summary: 'Supprimer une adresse (les commandes passées conservent leur copie)' })
  async remove(@CurrentUser() u: AuthUser, @Param('id', new ZodPipe(ulidSchema)) id: string) {
    const { count } = await this.prisma.client.address.updateMany({ where: { publicId: id, userId: u.userId, deletedAt: null }, data: { deletedAt: new Date(), isDefault: false } });
    if (!count) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Adresse introuvable' });
    return { status: 'ok' as const };
  }
}
