import { css, defineComponent, html, ref, signal } from 'thane';

export const PrAbout = defineComponent(() => {
  const clicks = signal(0);
  const card = ref<HTMLElement>();
  return {
    template: html`
      <main>
        <h1 class="pr-about-title">About</h1>
        <p class="pr-seen">${document.prerendering ? 'Seen by the build' : 'Seen by a visitor'}</p>
        <div class="pr-card" ${card}></div>
        <button class="pr-count" @click=${clicks(clicks() + 1)}>Clicked ${clicks()}</button>
        <div style="height: 3000px"></div>
        <p class="pr-more" id="more">More</p>
      </main>
    `,
    styles: css`
      .pr-about-title {
        color: rgb(4, 5, 6);
      }
    `,
    onMount: () => {
      card.el.attachShadow({ mode: 'open', serializable: true }).innerHTML =
        '<style>b { color: rgb(9, 8, 7) }</style><b>In its shadow</b>';
    },
  };
});
