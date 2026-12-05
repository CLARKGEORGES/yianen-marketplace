'use client';
import { useState } from 'react';

export function Gallery({ images, title }: { images: { url: string | null; alt: string }[]; title: string }) {
  const list = images.filter((i) => i.url);
  const [i, setI] = useState(0);
  if (!list.length) return <div className="aspect-square rounded-2xl bg-subtle" role="img" aria-label={`${title} (aucune photo)`} />;
  return (
    <div className="flex flex-col gap-3">
      {/* Images servies par le CDN (S3 + CloudFront), dimensions déjà normalisées à l'envoi */}
      <img src={list[i]!.url!} alt={list[i]!.alt} className="aspect-square w-full rounded-2xl bg-white object-contain" />
      {list.length > 1 ? (
        <ul className="flex gap-2 overflow-x-auto" aria-label="Photos du produit">
          {list.map((img, n) => (
            <li key={img.url}>
              <button type="button" onClick={() => setI(n)} aria-current={n === i} aria-label={`Photo ${n + 1} sur ${list.length}`} className="size-16 overflow-hidden rounded-lg border-2 border-transparent aria-[current=true]:border-primary-700">
                <img src={img.url!} alt="" className="size-full object-cover" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
