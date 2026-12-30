import { defineBuild, filesIn } from 'thane/build';

const prices = JSON.parse(filesIn('prices.json')[0]!.text) as Record<string, number>;
const rows = Object.entries(prices).map(([tea, price]) => `| ${tea} | ${price} |`);

/** A text that no file holds: it is made from the prices */
export default defineBuild({
  texts: {
    'docs/prices.md': `---
title: Prices
order: 3
---

| Tea | Price |
| --- | --- |
${rows.join('\n')}

How to [brew them](guide/brewing/gongfu.md).
`,
  },
});
