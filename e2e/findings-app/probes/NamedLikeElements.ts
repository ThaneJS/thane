import { css, defineComponent, html, repeat, signal } from 'thane';
import { expose } from '../services/Expose.js';

// Components declared under the names of elements of HTML, as a small set of parts is named. Each shows what it
// holds: its host is an element of its own, and not the browser's dialog, link, input, select, image or header.
const Dialog = defineComponent(() => html`<p class="nl-text">dialog</p>`);
const Link = defineComponent(() => html`<span class="nl-text">link</span>`);
const Input = defineComponent(() => html`<span class="nl-text">input</span>`);
const Select = defineComponent(() => html`<span class="nl-text">select</span>`);
const Image = defineComponent(() => html`<span class="nl-text">image</span>`);
const Header = defineComponent(() => ({
  template: html`<span class="nl-text">header</span>`,
  styles: css`
    .nl-text {
      color: rgb(21, 22, 23);
    }
  `,
}));
const Option = defineComponent<{ label: string }>(({ props }) => html`<span class="nl-text">${props.label}</span>`);

export const FindingsNamedLikeElements = defineComponent(() => {
  const rows = signal([{ id: 1, label: 'first option' }]);
  return html`
    <div class="nl-parts">${Dialog({})} ${Link({})} ${Input({})} ${Select({})} ${Image({})} ${Header({})}</div>
    <ul class="nl-rows">
      ${repeat(rows(), (row) => html`<li>${Option({ label: row.label })}</li>`, { key: 'id' })}
    </ul>
  `;
});

const RowCard = defineComponent<{ label: string }>(({ props }) => html`<b>${props.label}</b>`);
const Summary = defineComponent<{ label: string }>(({ props }) => ({
  template: html`<b>${props.label}</b>`,
  styles: css`
    :host {
      display: inline-flex;
    }
  `,
}));

// A component that is a whole row of a list stands in its own element, which its parent's stylesheet addresses. It is a
// block there, where the same component elsewhere is inline, until the component's styles or the parent's say otherwise
export const FindingsComponentRowElement = defineComponent(() => {
  const rows = signal([1, 2]);
  expose('componentRowElement', { rows });
  return {
    template: html`
      <div class="cre-cards">${repeat(rows(), (n) => RowCard({ label: `card ${n}` }))}</div>
      <div class="cre-summaries">${repeat(rows(), (n) => Summary({ label: `summary ${n}` }))}</div>
      <div class="cre-grid">${repeat(rows(), (n) => RowCard({ label: `cell ${n}` }))}</div>
      <p class="cre-alone">${RowCard({ label: 'alone' })}</p>
    `,
    styles: css`
      row-card {
        color: rgb(31, 32, 33);
      }
      .cre-grid row-card {
        display: grid;
      }
    `,
  };
});
