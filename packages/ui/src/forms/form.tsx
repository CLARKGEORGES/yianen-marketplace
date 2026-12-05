'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';
import {
  Controller, FormProvider, useForm, useFormContext, type DefaultValues, type FieldPath, type FieldValues,
  type ControllerRenderProps, type Resolver,
} from 'react-hook-form';
import type { z } from 'zod';
import { Label } from '../primitives/label';
import { cn } from '../lib/cn';

export { FormProvider as Form };

/** Formulaire typé et validé par un schéma Zod partagé avec l'API (@yianen/validation). */
export function useZodForm<TIn extends FieldValues, TOut extends FieldValues>(schema: z.ZodType<TOut, TIn>, defaultValues?: DefaultValues<TIn>) {
  const resolver = zodResolver(schema as never) as unknown as Resolver<TIn, unknown, TOut>;
  return useForm<TIn, unknown, TOut>({ resolver, defaultValues, mode: 'onTouched' });
}

/**
 * Champ de formulaire accessible : libellé relié, aide, message d'erreur annoncé, aria-invalid.
 * L'enfant reçoit les props du champ (value, onChange, onBlur, name, ref, id, aria-*).
 */
export function FormField<T extends FieldValues>({ name, label, description, className, children }: {
  name: FieldPath<T>; label: string; description?: ReactNode; className?: string;
  children: ReactElement | ((field: ControllerRenderProps<T, FieldPath<T>> & { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode);
}) {
  const { control } = useFormContext<T>();
  const id = useId();
  const descId = `${id}-desc`;
  const errId = `${id}-err`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const describedBy = [description ? descId : null, fieldState.error ? errId : null].filter(Boolean).join(' ') || undefined;
        const props = { ...field, value: (field.value ?? '') as typeof field.value, id, 'aria-invalid': Boolean(fieldState.error), 'aria-describedby': describedBy };
        return (
          <div className={cn('flex flex-col gap-1.5', className)}>
            <Label htmlFor={id}>{label}</Label>
            {typeof children === 'function' ? children(props) : isValidElement(children) ? cloneElement(children, props as Record<string, unknown>) : null}
            {description ? <p id={descId} className="text-xs text-muted">{description}</p> : null}
            {fieldState.error ? <p id={errId} role="alert" className="text-xs font-semibold text-danger">{fieldState.error.message}</p> : null}
          </div>
        );
      }}
    />
  );
}
