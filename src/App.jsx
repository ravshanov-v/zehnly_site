import { Suspense, useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, Outlet, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider } from './context/LanguageContext.jsx';
import { useLanguage } from './context/useLanguage.js';
import ToastProvider from './context/ToastProvider.jsx';
import Navbar from './Components/Navbar/Navbar.jsx';
import Footer from './Components/Footer/Footer.jsx';
import NotFound from './Pages/NotFound/NotFound.jsx';
import routes from './routes.jsx';
import { categoryMeta, totalQuestions } from './Pages/Zakovat/Categories/meta.js';
import { formatQuestionTotal } from './utils/questionCount.js';

const layoutRoutes = routes.filter((route) => !route.standalone);
const standaloneRoutes = routes.filter((route) => route.standalone);

const SITE_URL = 'https://kredorium.uz';
const formattedTotalQuestions = formatQuestionTotal(totalQuestions);

const PAGE_META_KEYS = {
  '/': { title: 'meta.home.title', description: 'meta.home.description' },
  '/oquv-maskanlari': {
    title: 'meta.centers.title',
    description: 'meta.centers.description',
  },
  '/zakovat': { title: 'meta.arena.title', description: 'meta.arena.description' },
  '/reyting': {
    title: 'meta.leaderboard.title',
    description: 'meta.leaderboard.description',
  },
  '/ai-yordamchi': { title: 'meta.ai.title', description: 'meta.ai.description' },
  '/auth/recover': {
    title: 'meta.recover.title',
    description: 'meta.recover.description',
  },
};

const NOT_FOUND_META_KEYS = {
  title: 'meta.notFound.title',
  description: 'meta.notFound.description',
};

const META_VARS = {
  count: formattedTotalQuestions,
  subjects: categoryMeta.length,
};

function setMeta(selector, attribute, value) {
  const node = document.head.querySelector(selector);
  if (node) node.setAttribute(attribute, value);
}

function RouteMeta() {
  const location = useLocation();
  const { t } = useLanguage();

  useEffect(() => {
    const pathname = location.pathname.replace(/\/+$/, '') || '/';
    const isNotFound = !PAGE_META_KEYS[pathname];
    const metaKeys = isNotFound ? NOT_FOUND_META_KEYS : PAGE_META_KEYS[pathname];
    const title = t(metaKeys.title, META_VARS);
    const description = t(metaKeys.description, META_VARS);
    const canonicalUrl = pathname === '/' ? `${SITE_URL}/` : `${SITE_URL}${pathname}`;

    document.title = title;
    setMeta('meta[name="description"]', 'content', description);
    setMeta(
      'meta[name="robots"]',
      'content',
      isNotFound
        ? 'noindex, nofollow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    );
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[property="og:description"]', 'content', description);
    setMeta('meta[property="og:url"]', 'content', canonicalUrl);
    setMeta('meta[name="twitter:title"]', 'content', title);
    setMeta('meta[name="twitter:description"]', 'content', description);
    setMeta('link[rel="canonical"]', 'href', canonicalUrl);
  }, [location.pathname, t]);
}

function ScrollToTop() {
  const location = useLocation();

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.key, location.pathname, location.search, location.hash]);

  return null;
}

function RouteFallback() {
  const { t } = useLanguage();

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <span className="relative flex h-10 w-10 items-center justify-center">
        <span className="absolute inset-0 animate-spin rounded-full border border-hairline border-t-ember" />
        <span className="h-1.5 w-1.5 rounded-full bg-ember" />
      </span>
      <span className="font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
        {t('common.loading')}
      </span>
    </div>
  );
}

function StandaloneFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper">
      <span className="relative flex h-10 w-10 items-center justify-center">
        <span className="absolute inset-0 animate-spin rounded-full border border-hairline border-t-ember" />
        <span className="h-1.5 w-1.5 rounded-full bg-ember" />
      </span>
    </div>
  );
}

function Layout() {
  const { t } = useLanguage();

  return (
    <div className="flex min-h-screen flex-col transition-colors duration-300">
      <a
        href="#main-content"
        className="sr-only z-[80] rounded-lg bg-ember px-4 py-2 text-sm font-semibold text-ember-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t('common.skipToContent')}
      </a>
      <Navbar />
      <main id="main-content" className="mx-auto w-full max-w-[1240px] flex-1 px-5 py-8 sm:px-8 sm:py-10">
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <BrowserRouter>
          <ToastProvider>
            <ScrollToTop />
            <RouteMeta />
            <Routes>
                {standaloneRoutes.map((route) => (
                  <Route
                    key={route.path}
                    path={route.path}
                    element={<Suspense fallback={<StandaloneFallback />}>{route.element}</Suspense>}
                  />
                ))}
                <Route element={<Layout />}>
                  {layoutRoutes.map((route) => (
                    <Route key={route.path} path={route.path} element={route.element} />
                  ))}
                  <Route path="*" element={<NotFound />} />
                </Route>
            </Routes>
          </ToastProvider>
        </BrowserRouter>
      </LanguageProvider>
    </ThemeProvider>
  );
}
