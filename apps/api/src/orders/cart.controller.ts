import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { cartAddSchema, cartQuantitySchema, ulidSchema } from '@yianen/validation';
import type { z } from 'zod';
import { CurrentUser, MaybeUser, OptionalAuth, type AuthUser } from '../access/decorators';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { RateLimit } from '../security/rate-limit';
import { CartService } from './cart.service';

const TOKEN_HEADER = 'x-cart-token';

/** Panier : connecté (jeton d'accès) ou invité (en-tête X-Cart-Token renvoyé à la première ajout). */
@ApiTags('Panier')
@ApiHeader({ name: 'X-Cart-Token', required: false, description: 'Jeton du panier invité' })
@Controller('cart')
export class CartController {
  constructor(private readonly carts: CartService) {}

  @Get()
  @OptionalAuth()
  @ApiOperation({ operationId: 'cartGet', summary: 'Mon panier (prix actuels, disponibilités, anomalies, par boutique)' })
  async get(@MaybeUser() u: AuthUser | null, @Req() req: Request) {
    const c = await this.carts.resolve(u?.userId ?? null, req.header(TOKEN_HEADER), false);
    return this.carts.view(c?.id ?? null);
  }

  @Post('items')
  @OptionalAuth()
  @RateLimit({ name: 'cart-ip', limit: 300, windowSeconds: 60, by: ['ip'] })
  @ApiOperation({ operationId: 'cartAdd', summary: 'Ajouter un article' })
  @ApiZodBody(cartAddSchema)
  async add(@MaybeUser() u: AuthUser | null, @ZBody(cartAddSchema) b: z.output<typeof cartAddSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const c = (await this.carts.resolve(u?.userId ?? null, req.header(TOKEN_HEADER), true))!;
    await this.carts.add(c.id, b.variantId, b.quantity);
    if (c.newToken) res.setHeader('X-Cart-Token', c.newToken);
    return { ...(await this.carts.view(c.id)), ...(c.newToken ? { cartToken: c.newToken } : {}) };
  }

  @Patch('items/:variantId')
  @OptionalAuth()
  @ApiOperation({ operationId: 'cartSetQuantity', summary: 'Modifier la quantité' })
  @ApiZodBody(cartQuantitySchema)
  async set(@MaybeUser() u: AuthUser | null, @Param('variantId', new ZodPipe(ulidSchema)) id: string, @ZBody(cartQuantitySchema) b: z.output<typeof cartQuantitySchema>, @Req() req: Request) {
    const c = await this.carts.resolve(u?.userId ?? null, req.header(TOKEN_HEADER), false);
    if (c) await this.carts.setQuantity(c.id, id, b.quantity);
    return this.carts.view(c?.id ?? null);
  }

  @Delete('items/:variantId')
  @OptionalAuth()
  @ApiOperation({ operationId: 'cartRemove', summary: 'Retirer un article' })
  async remove(@MaybeUser() u: AuthUser | null, @Param('variantId', new ZodPipe(ulidSchema)) id: string, @Req() req: Request) {
    const c = await this.carts.resolve(u?.userId ?? null, req.header(TOKEN_HEADER), false);
    if (c) await this.carts.remove(c.id, id);
    return this.carts.view(c?.id ?? null);
  }

  @Post('merge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'cartMerge', summary: 'Fusionner le panier invité (X-Cart-Token) dans mon panier après connexion' })
  async merge(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const token = req.header(TOKEN_HEADER);
    const r = token ? await this.carts.merge(u.userId, token) : { merged: 0 };
    const c = await this.carts.resolve(u.userId, undefined, false);
    return { ...r, cart: await this.carts.view(c?.id ?? null) };
  }
}
