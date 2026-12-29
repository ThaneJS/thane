import { defineRoutes, searchString } from 'thane/router';
import { HomePage } from './pages/Home.js';
import { LoadingPage } from './pages/Loading.js';

// The specs open the app with ?loading=page for a loading page of its own, and with ?loading=bar for the router's
// bar as an app may want it; the other specs have the bar as it is
const wanted = new URLSearchParams(window.location.search).get('loading');
const loading =
  wanted === 'page'
    ? { component: LoadingPage }
    : wanted === 'bar'
      ? { color: 'rgb(255, 99, 71)', height: '6px', label: 'Een oomblik', delay: 0 }
      : {};

const Routes = defineRoutes({
  '/': { component: HomePage, meta: { title: 'Home' } },
  '/about': { component: () => import('./pages/About.js').then((m) => m.AboutPage), meta: { title: 'About' } },
  '/users/:id': {
    component: () => import('./pages/User.js').then((m) => m.UserPage),
    meta: { title: 'User' },
    search: { tab: searchString('none') },
  },
  '/notes/:id': { component: () => import('./pages/Note.js').then((m) => m.NotePage) },
  '/old-about': { redirectTo: '/about' },
  '/members/:id': { redirectTo: (route) => `/users/${route.params.id}` },
  // Entered only when the query says so; otherwise sent home
  '/private': {
    component: () => import('./pages/About.js').then((m) => m.AboutPage),
    canEnter: (route) => route.searchParams.get('key') === 'open' || '/',
  },
  'notFound': {
    component: () => import('./pages/NotFound.js').then((m) => m.NotFoundPage),
    meta: { title: '404 — Not Found' },
  },
  'error': { component: () => import('./pages/Error.js').then((m) => m.ErrorPage), meta: { title: 'Error' } },
  'loading': loading,
});

export default Routes;
