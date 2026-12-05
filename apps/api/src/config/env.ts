import { apiEnvSchema, parseEnv, type ApiEnv } from '@yianen/validation';

export const API_ENV = Symbol('API_ENV');
export type { ApiEnv };

export const loadApiEnv = (env: NodeJS.ProcessEnv = process.env): ApiEnv => parseEnv(apiEnvSchema, env);
