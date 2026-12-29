import { AppHeader } from '../home/AppHeader';
import { EULA_DRAFT, EULA_VERSION } from '../model/eula';
import { EulaText } from './EulaText';

/**
 * The End User License Agreement (#/eula), readable without signing in: the "I agree" screen
 * (EulaGate.tsx) shows the same text. It stays in English, as the attorney wrote it.
 */
export function EulaPage() {
  return (
    <div className="home">
      <AppHeader />
      <main className="home-main legal-doc" lang="en" data-testid="eula-page">
        <h2>End User License Agreement</h2>
        <p className="legal-meta">
          Bergeron Maps LLC. Version {EULA_VERSION}.
          {EULA_DRAFT && ' Draft: this text is waiting for our attorney’s final review.'}
        </p>
        <EulaText />
      </main>
    </div>
  );
}
