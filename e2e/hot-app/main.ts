import { mount } from 'thane';
import { HotApp } from './components/App.js';

// The entry: when it changes, the page reloads
document.title = 'hot 1';
mount(HotApp, { target: document.getElementById('app')! });

// A page the entry loads when asked, as a lazy route is: its file is not in the page until then
document.getElementById('load-page')!.addEventListener('click', async () => {
  const { HotPage } = await import('./pages/Later.js');
  mount(HotPage, { target: document.getElementById('page')! });
});
