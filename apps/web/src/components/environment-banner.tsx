import type { Environment } from '../server/surface';
import { t, type MessageKey } from '../i18n/messages';

const BANNER: Partial<Record<Environment, MessageKey>> = {
  local: 'component.envBanner.local',
  preview: 'component.envBanner.preview',
  staging: 'component.envBanner.staging',
};

/** "Staging · synthetic data" etc. on every page outside production (33 §4.1). */
export function EnvironmentBanner({ environment }: { environment: Environment }) {
  const key = BANNER[environment];
  if (!key) return null;
  return (
    <div className="pa-env-banner" role="note">
      {t(key)}
    </div>
  );
}
