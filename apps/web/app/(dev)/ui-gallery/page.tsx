/* eslint-disable pantheons/page-id-export -- developer-only gallery, not a blueprint page; 404 in production */
import { Gallery } from '@pantheons/ui/gallery';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** /ui-gallery?theme=light|dark — every @pantheons/ui component in one mood. */
export default async function UiGalleryPage({ searchParams }: { searchParams: SearchParams }) {
  const { theme } = await searchParams;
  return (
    <Gallery
      theme={theme === 'dark' ? 'dark' : 'light'}
      themeHrefs={{ light: '/ui-gallery?theme=light', dark: '/ui-gallery?theme=dark' }}
      shellHref={(name) => `/ui-gallery/shell/${name}`}
    />
  );
}
