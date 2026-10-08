import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { getServerEnv } from '@/server/env';
import '@pantheons/ui/styles.css';
import '@pantheons/ui/gallery.css';

export const metadata: Metadata = {
  title: 'UI gallery',
  robots: { index: false, follow: false },
};

/**
 * Developer-only design-system gallery (@pantheons/ui). Excluded from production: every
 * request in the `production` environment gets a 404, decided at request time from the
 * server environment (build once, DV5: no build flag). Outside production the root layout
 * already renders the environment banner.
 */
export default async function DevGalleryLayout({ children }: { children: ReactNode }) {
  await connection();
  if (getServerEnv().ENVIRONMENT === 'production') notFound();
  return children;
}
