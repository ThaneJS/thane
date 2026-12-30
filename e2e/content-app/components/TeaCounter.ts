import { css, defineComponent, html, onCleanup, signal } from 'thane';

/** A component that the texts use, and nothing else in the app */
export const TeaCounter = defineComponent<{ start?: number; label: string }>(({ props }) => {
  const cups = signal(props.start ?? 0);
  onCleanup(() => document.body.setAttribute('data-counter-ended', String(cups())));
  return {
    template: html`<button class="cups" @click=${() => cups(cups() + 1)}>${props.label}: ${cups()}</button>`,
    styles: css`
      .cups {
        color: rgb(0, 100, 0);
      }
    `,
  };
});
