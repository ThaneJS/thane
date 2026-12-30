import { defineComponent, html, type Fragment } from 'thane';

/** A component that shows the text between its tags */
export const TeaBox = defineComponent<{ heading: string; children: Fragment }>(
  ({ props }) => html`
    <section class="box">
      <strong class="box-heading">${props.heading}</strong>
      ${props.children}
      <div role="tabpanel" aria-label="With milk"
        ><p>First the <a href="/docs/guide/leaves#green-tea">tea</a>.</p></div
      >
      <div role="tabpanel" aria-label="With lemon" hidden>
        <pre><code class="language-ts">squeeze(lemon);</code></pre>
      </div>
    </section>
  `,
);
