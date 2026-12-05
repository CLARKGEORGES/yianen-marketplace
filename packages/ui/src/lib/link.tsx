'use client';
import { createContext, forwardRef, useContext, type AnchorHTMLAttributes, type ComponentType } from 'react';

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };
const LinkContext = createContext<ComponentType<LinkProps> | null>(null);

/** Permet aux applications Next.js de fournir leur composant <Link> (navigation sans rechargement). */
export const LinkProvider = LinkContext.Provider;

export const UiLink = forwardRef<HTMLAnchorElement, LinkProps>((props, ref) => {
  const Custom = useContext(LinkContext);
  return Custom ? <Custom {...props} /> : <a ref={ref} {...props} />;
});
UiLink.displayName = 'UiLink';
