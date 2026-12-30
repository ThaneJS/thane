import { defineRoutes, metaName } from 'thane/router';

const Routes = defineRoutes(
  {
    '/': { component: () => import('./pages/Home.js').then((m) => m.HomePage) },
    '/about': { component: () => import('./pages/About.js').then((m) => m.AboutPage), meta: { siteName: 'About tea' } },
    '/docs': { component: () => import('./pages/Docs.js').then((m) => m.DocsPage) },
    '/docs/:slug': { component: () => import('./pages/Doc.js').then((m) => m.DocPage) },
    '/docs/guide/:slug': { component: () => import('./pages/Guide.js').then((m) => m.GuidePage) },
    '/blog': {
      component: () => import('./pages/Blog.js').then((m) => m.BlogPage),
      meta: { title: 'Blog', description: 'What is new' },
    },
    '/blog/:slug': { component: () => import('./pages/Post.js').then((m) => m.PostPage) },
    '/tour': {
      component: () => import('./pages/Tour.js').then((m) => m.TourPage),
      meta: { title: 'The tour', description: 'A page without a text' },
    },
    'notFound': { component: () => import('./pages/NotFound.js').then((m) => m.NotFoundPage), meta: { title: 'Lost' } },
  },
  {
    meta: { siteUrl: 'https://tea.example', titleTemplate: '%s | Tea', description: 'All about tea' },
    customMeta: { category: metaName('category') },
  },
);

export default Routes;
