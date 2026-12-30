---
title: First steps
description: 'Make your first cup: water, leaves and time'
order: 1
---

<!-- A note of the author's, for nobody else -->

Boil **water** and read on in [the guide](guide/leaves.md#green-tea), or on [this page](#pour-it), or see
[the list](/docs) and [the project](https://thanejs.dev).

![A cup of tea](cup.svg)

## Boil the water

```ts title="src/kettle.ts" {2}
const water = signal(20);
water(100);
```

> [!TIP]
> Use **soft** water.

## Pour it {#pour-it}

<TeaCounter label="Cups" start={2} />

<TeaBox heading="Remember">

Tea is _hot_. Here is <TeaCounter label="Inside" /> in a line.

</TeaBox>

| Tea   | Minutes |
| ----- | ------: |
| Green |       2 |

- [x] boiled
- [ ] poured
