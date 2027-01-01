import { defineComponent, signal, html, repeat, when, type Fragment } from 'thane';
import { expose } from '../services/Expose.js';

interface PanelProps {
  title: string;
  body: Fragment;
  footer?: Fragment;
}

// A child with two slots: its body in its content, its footer (optional) in a when() branch of its own
const HardeningSlotPanel = defineComponent<PanelProps>(({ props }) => {
  const expanded = signal(true);
  expose(`slotPanel${props.title}`, { expanded });
  return html`<section class="slot-panel">
    <h3>${props.title}</h3>
    <div class="slot-body">${props.body}</div>
    ${when(expanded(), html`<footer class="slot-footer">${props.footer}</footer>`)}
  </section>`;
});

const Chip = defineComponent<{ text: string }>(({ props }) => html`<em class="chip">${props.text}</em>`);
const Frame = defineComponent<{ body: Fragment }>(({ props }) => html`<div class="frame">${props.body}</div>`);

// A component that is a whole branch, row or slot is its call
export const HardeningSoleCalls = defineComponent(() => {
  const user = signal<{ name: string } | null>({ name: 'ada' });
  const open = signal(true);
  const rows = signal([
    { id: 1, name: 'one' },
    { id: 2, name: 'two' },
  ]);
  expose('soleCalls', { user, open, rows });
  return html`<div>
    <p class="sole-branch">${when(user(), (u) => Chip({ text: u.name }), Chip({ text: 'nobody' }))}</p>
    <div class="sole-slot">${Frame({ body: Chip({ text: user()?.name ?? 'nobody' }) })}</div>
    <div class="sole-when">${Frame({ body: when(open(), Chip({ text: 'open' }), Chip({ text: 'closed' })) })}</div>
    <div class="sole-given"
      >${when(user(), (u) => Frame({ body: html`<b @click=${() => user({ name: u.name + '!' })}>${u.name}</b>` }))}</div
    >
    <div class="sole-rows">${repeat(rows(), (row) => Frame({ body: html`<i>${row.name}</i>` }), { key: 'id' })}</div>
  </div>`;
});

// The parent passes templates that read its signals and call its handlers
export const HardeningSlots = defineComponent(() => {
  const count = signal(1);
  const shown = signal(true);
  const withFooter = signal(true);
  const bump = () => count(count() + 1);
  const subscribers = () => (count as unknown as { _s: unknown[] })._s.filter((s) => s !== null).length;
  expose('slots', { count, shown, withFooter, subscribers });
  return html`<div>
    ${when(
      shown(),
      HardeningSlotPanel({
        title: 'Panel',
        body: html`<p class="slot-count">count ${count()}</p> <button class="slot-bump" @click=${bump}>bump</button>`,
        footer: html`<i class="slot-note">${count() > 2 ? 'many' : 'few'}</i>`,
      }),
    )}
    ${when(withFooter(), html`<div class="slot-bare">${HardeningSlotPanel({ title: 'Bare', body: html`<b>bare</b>` })}</div>`)}
  </div>`;
});
