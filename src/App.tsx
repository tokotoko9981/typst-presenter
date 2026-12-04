import { lazy, Suspense, useEffect, useState } from 'react';
import { I18nProvider } from './core/i18n/I18nContext.tsx';
import { ThemeProvider } from './core/theme/ThemeContext.tsx';

const AudienceView = lazy(() =>
  import('./features/audience/AudienceView.tsx').then((m) => ({ default: m.AudienceView })),
);
const PresenterConsole = lazy(() =>
  import('./features/presenter/PresenterConsole.tsx').then((m) => ({
    default: m.PresenterConsole,
  })),
);

type AppRoute = 'presenter' | 'audience';

function resolveRoute(hash: string): AppRoute {
  const pathPart = hash.replace(/^#/, '').split('?')[0] ?? '/';
  if (pathPart === '/audience' || pathPart.startsWith('/audience/')) {
    return 'audience';
  }
  return 'presenter';
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => resolveRoute(window.location.hash));

  useEffect(() => {
    const onHashChange = () => {
      setRoute(resolveRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <ThemeProvider>
      <I18nProvider>
        <Suspense fallback={null}>
          {route === 'audience' ? <AudienceView /> : <PresenterConsole />}
        </Suspense>
      </I18nProvider>
    </ThemeProvider>
  );
}

export default App;
