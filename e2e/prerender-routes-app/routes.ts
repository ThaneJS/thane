import { defineRoutes } from 'thane/router';
import { PaHome } from './pages/Home.js';

const Routes = defineRoutes({
  '/': { component: PaHome, meta: { title: 'Routes alone' } },
  '/later': { component: () => import('./pages/Later.js').then((m) => m.PaLater), meta: { title: 'Later' } },
  'notFound': { component: () => import('./pages/NotFound.js').then((m) => m.PaNotFound) },
});

export default Routes;
