import { defineComponent, html, type Fragment } from 'thane';

/** A component that shows the text between its tags */
export const TeaBox = defineComponent<{ heading: string; children: Fragment }>(
  ({ props }) => html`
    <section class="box">
      <strong class="box-heading">${props.heading}</strong>
      ${props.children}
    </section>
  `,
);
