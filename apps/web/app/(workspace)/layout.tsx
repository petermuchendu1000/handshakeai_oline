import type { ReactNode } from 'react';
import './workspace.css';

/**
 * Workspace route-group layout (W §0): the full-screen focus surface. The baseline CSP header (default-src 'self',
 * 30 §3.5) already forbids any third-party origin on this surface, which is the C9/W §0.1 "no third-party extension
 * prompts, no external tools over the content" guarantee. A dedicated control that asserts this per surface
 * (`sec.workspace_csp_no_third_party`) is a middleware change outside this module's owned paths (reported).
 */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return children;
}
