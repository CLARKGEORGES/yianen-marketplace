import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Fusionne des classes Tailwind en résolvant les conflits (style shadcn/ui). */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
