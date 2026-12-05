import type { MetadataRoute } from 'next';

// Jamais indexé par les moteurs de recherche.
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
