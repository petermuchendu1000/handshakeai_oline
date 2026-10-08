/* eslint-disable pantheons/page-id-export -- developer-only gallery, not a blueprint page; 404 in production */
import { notFound } from 'next/navigation';
import { ShellPreview, shellNames, type ShellName } from '@pantheons/ui/gallery';

type Params = Promise<{ name: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function isShellName(value: string): value is ShellName {
  return (shellNames as readonly string[]).includes(value);
}

/** /ui-gallery/shell/<marketing|practitioner|workspace|lab|ops>?theme=light|dark */
export default async function UiGalleryShellPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { name } = await params;
  const { theme } = await searchParams;
  if (!isShellName(name)) notFound();
  return (
    <ShellPreview
      name={name}
      galleryHref="/ui-gallery"
      {...(theme === 'dark' || theme === 'light' ? { theme } : {})}
    />
  );
}
