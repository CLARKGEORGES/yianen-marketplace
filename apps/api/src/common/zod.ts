import { applyDecorators, Body, Query, UnprocessableEntityException, type PipeTransform } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { z } from 'zod';

/** Valide et transforme une entrée avec un schéma Zod partagé (@yianen/validation). Erreur 422 détaillée par champ. */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}
  transform(value: unknown): z.output<S> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_FAILED',
        message: 'Données invalides',
        details: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return r.data;
  }
}

/** Schéma JSON (OpenAPI) dérivé du schéma Zod — une seule source de vérité. */
export function openApiSchema(schema: z.ZodType, io: 'input' | 'output' = 'input'): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Record<string, unknown>;
  return rest;
}

export const ZBody = <S extends z.ZodType>(schema: S) => Body(new ZodPipe(schema));
export const ZQuery = <S extends z.ZodType>(schema: S) => Query(new ZodPipe(schema));
export const ApiZodBody = (schema: z.ZodType) => applyDecorators(ApiBody({ schema: openApiSchema(schema) }));
export const ApiZodQuery = (name: string, schema: z.ZodType) => applyDecorators(ApiQuery({ name, schema: openApiSchema(schema), required: false }));
