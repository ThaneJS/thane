import { definePage, html, signal } from 'thane';
import { TeaCounter } from '../components/TeaCounter.js';

/** A page made of components, without a text: a build with `--prerender` makes Markdown of what it shows */
export const TourPage = definePage('/tour', () => {
  const leaves = signal(3);
  return html`
    <main>
      <h1>The <em>tour</em></h1>
      <p class="lead">Tea in ${leaves()} leaves, <strong>made</strong> with <code>signal()</code>.</p>
      ${TeaCounter({ label: 'Cups' })}
      <a class="card" href="/docs/first-steps" style="display: block">
        <h2>First steps</h2>
        <p>Make a cup.</p>
      </a>
      <p hidden>Not shown.</p>
    </main>
  `;
});
