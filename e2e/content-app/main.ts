/**
 * A site whose texts are Markdown in `content/`: documents with a menu, a blog, an about page and a home page, with
 * components, code, notes, images and links in the texts. Its own TypeScript project, so that its generated types do not
 * meet another app's.
 */
import { mount } from 'thane';
import { ContentShell } from './components/Shell.js';
import Routes from './routes.js';

mount(ContentShell, { target: document.getElementById('app')!, routes: Routes });
