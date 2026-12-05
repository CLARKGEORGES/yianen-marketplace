import { ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { slugify } from '@yianen/domain';
import { brandCreateSchema, categoryCreateSchema, categoryUpdateSchema } from '@yianen/validation';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermissions, type AuthUser } from '../access/decorators';
import { AuditService } from '../audit/audit.service';
import { ApiZodBody, ZBody, ZodPipe } from '../common/zod';
import { PrismaService } from '../infra/prisma.service';
import { clientInfo } from '../security/client-info';

const idParam = new ZodPipe(z.string().regex(/^\d{1,18}$/));
type CategoryNode = { id: string; name: string; slug: string; children: CategoryNode[] };

/** Construit l'arbre à partir d'une liste à plat (chemins matérialisés « /1/5/23/ »). */
export function buildTree(rows: { id: bigint; parentId: bigint | null; name: string; slug: string; position: number }[]): CategoryNode[] {
  const nodes = new Map(rows.map((r) => [r.id.toString(), { id: r.id.toString(), name: r.name, slug: r.slug, children: [] as CategoryNode[], position: r.position }]));
  const roots: (CategoryNode & { position: number })[] = [];
  for (const r of rows) {
    const n = nodes.get(r.id.toString())!;
    const parent = r.parentId ? nodes.get(r.parentId.toString()) : undefined;
    if (parent) parent.children.push(n); else if (!r.parentId) roots.push(n);
  }
  const sort = (list: (CategoryNode & { position?: number })[]): CategoryNode[] =>
    list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name, 'fr'))
      .map(({ id, name, slug, children }) => ({ id, name, slug, children: sort(children as (CategoryNode & { position?: number })[]) }));
  return sort(roots);
}

@ApiTags('Catalogue — catégories et marques')
@Controller()
export class CategoriesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Public()
  @Get('public/categories')
  @ApiOperation({ operationId: 'publicCategories', summary: 'Arbre des catégories actives' })
  async publicTree() {
    // Une catégorie inactive masque aussi ses sous-catégories
    const rows = await this.prisma.client.category.findMany({ where: { isActive: true } });
    return buildTree(rows);
  }

  @Public()
  @Get('public/brands')
  @ApiOperation({ operationId: 'publicBrands', summary: 'Marques actives' })
  async publicBrands() {
    const rows = await this.prisma.client.brand.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
    return rows.map((b) => ({ id: b.id.toString(), name: b.name, slug: b.slug }));
  }

  @ApiBearerAuth()
  @Post('admin/categories')
  @RequirePermissions('categories:write')
  @ApiOperation({ operationId: 'adminCategoryCreate', summary: 'Créer une catégorie' })
  @ApiZodBody(categoryCreateSchema)
  async create(@CurrentUser() u: AuthUser, @ZBody(categoryCreateSchema) body: z.output<typeof categoryCreateSchema>, @Req() req: Request) {
    const parent = body.parentId ? await this.prisma.client.category.findUnique({ where: { id: BigInt(body.parentId) } }) : null;
    if (body.parentId && !parent) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Catégorie parente introuvable' });
    if (parent && parent.depth >= 4) throw new ConflictException({ code: 'CATEGORY_TOO_DEEP', message: '5 niveaux maximum' });
    const slug = body.slug ?? slugify(body.name);
    if (await this.prisma.client.category.findUnique({ where: { slug } })) throw new ConflictException({ code: 'SLUG_TAKEN', message: 'Adresse (slug) déjà utilisée' });
    const c = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.category.create({
        data: { name: body.name, slug, parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 0, path: '/', position: body.position ?? 0,
          isActive: body.isActive ?? true, requiresReviewOnEdit: body.requiresReviewOnEdit ?? true, seoTitle: body.seoTitle, seoDescription: body.seoDescription },
      });
      return tx.category.update({ where: { id: created.id }, data: { path: `${parent?.path ?? '/'}${created.id}/` } });
    });
    await this.audit.log({ action: 'catalog.category_created', resourceType: 'category', resourceId: c.id.toString(), actorId: u.userId, after: body, client: clientInfo(req) });
    return { id: c.id.toString(), path: c.path, slug: c.slug };
  }

  @ApiBearerAuth()
  @Patch('admin/categories/:id')
  @RequirePermissions('categories:write')
  @ApiOperation({ operationId: 'adminCategoryUpdate', summary: 'Modifier ou déplacer une catégorie (les chemins des descendants sont recalculés)' })
  @ApiZodBody(categoryUpdateSchema)
  async update(@CurrentUser() u: AuthUser, @Param('id', idParam) id: string, @ZBody(categoryUpdateSchema) body: z.output<typeof categoryUpdateSchema>, @Req() req: Request) {
    const c = await this.prisma.client.category.findUnique({ where: { id: BigInt(id) } });
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Catégorie introuvable' });
    if (body.slug && body.slug !== c.slug && (await this.prisma.client.category.findUnique({ where: { slug: body.slug } }))) {
      throw new ConflictException({ code: 'SLUG_TAKEN', message: 'Adresse (slug) déjà utilisée' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      let move: { parentId: bigint | null; path: string; depth: number } | null = null;
      if (body.parentId !== undefined && (body.parentId ?? null) !== (c.parentId?.toString() ?? null)) {
        const parent = body.parentId ? await tx.category.findUnique({ where: { id: BigInt(body.parentId) } }) : null;
        if (body.parentId && !parent) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Catégorie parente introuvable' });
        if (parent && parent.path.startsWith(c.path)) throw new ConflictException({ code: 'CATEGORY_CYCLE', message: 'Une catégorie ne peut pas être déplacée sous elle-même' });
        move = { parentId: parent?.id ?? null, path: `${parent?.path ?? '/'}${c.id}/`, depth: parent ? parent.depth + 1 : 0 };
        const descendants = await tx.category.findMany({ where: { path: { startsWith: c.path }, NOT: { id: c.id } } });
        if (move.depth + Math.max(0, ...descendants.map((d) => d.depth - c.depth)) > 4) throw new ConflictException({ code: 'CATEGORY_TOO_DEEP', message: '5 niveaux maximum' });
        for (const d of descendants) {
          await tx.category.update({ where: { id: d.id }, data: { path: move.path + d.path.slice(c.path.length), depth: move.depth + (d.depth - c.depth) } });
        }
      }
      const { parentId: _p, ...rest } = body;
      await tx.category.update({ where: { id: c.id }, data: { ...rest, ...(move ?? {}) } });
    });
    await this.audit.log({ action: 'catalog.category_updated', resourceType: 'category', resourceId: id, actorId: u.userId, before: { name: c.name, parentId: c.parentId?.toString() ?? null, isActive: c.isActive }, after: body, client: clientInfo(req) });
    return { status: 'ok' as const };
  }

  @ApiBearerAuth()
  @Post('admin/brands')
  @RequirePermissions('brands:write')
  @ApiOperation({ operationId: 'adminBrandCreate', summary: 'Créer une marque' })
  @ApiZodBody(brandCreateSchema)
  async createBrand(@CurrentUser() u: AuthUser, @ZBody(brandCreateSchema) body: z.output<typeof brandCreateSchema>, @Req() req: Request) {
    const slug = body.slug ?? slugify(body.name);
    if (await this.prisma.client.brand.findUnique({ where: { slug } })) throw new ConflictException({ code: 'SLUG_TAKEN', message: 'Marque déjà existante' });
    const b = await this.prisma.client.brand.create({ data: { name: body.name, slug, isActive: body.isActive ?? true } });
    await this.audit.log({ action: 'catalog.brand_created', resourceType: 'brand', resourceId: b.id.toString(), actorId: u.userId, after: body, client: clientInfo(req) });
    return { id: b.id.toString(), slug: b.slug };
  }
}
