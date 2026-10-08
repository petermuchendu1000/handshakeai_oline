import { hydrateRoot } from 'react-dom/client';
import { PageBody, pages } from './pages';

const file = document.documentElement.dataset.page;
const spec = pages.find((p) => p.file === file);
const root = document.getElementById('root');
if (spec && root) hydrateRoot(root, <PageBody spec={spec} />);
