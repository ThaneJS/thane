import { defineComponent, html } from 'thane';
import { HardeningIdsA } from '../components/IdsA.js';
import { HardeningIdsB } from '../components/IdsB.js';

// Two instances of one component and a second component, all using the same developer ids.
export const HardeningDuplicateIds = defineComponent(
  () =>
    html`<div class="ids-page">
      <div class="ids-one">${HardeningIdsA({ n: 1 })}</div>
      <div class="ids-two">${HardeningIdsA({ n: 2 })}</div>
      <div class="ids-three">${HardeningIdsB()}</div>
    </div>`,
);
