/// <reference types="node" />

/**
 * A site whose texts are Markdown in its `content/` folder (e2e/content-app): what a page shows of them, and what a
 * reader without scripts, a crawler and an agent get. Every test but the last runs on the production build in three
 * browsers, and on the prerendered and the development build in Chromium.
 */
import { expect, test, type Page } from '@playwright/test';
import { spawn } from 'child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import process from 'process';
import { fileURLToPath } from 'url';
import { pageMarkdown } from '../../src/compiler/cli/prerender/page-markdown.js';

const isDevelopment = (): boolean => test.info().project.name.includes('development');
const isPrerendered = (): boolean => test.info().project.name.includes('prerendered');

/** The app runs on the page: what a prerendered page came with is gone */
const open = async (page: Page, path: string): Promise<void> => {
  await page.goto(path);
  await expect(page.locator('style[data-thane-prerender]')).toHaveCount(0);
};

test.describe('a page shows its text', () => {
  test('the title, the text, and what the build makes of code, notes, tables and images', async ({ page }) => {
    await open(page, '/docs/first-steps');
    await expect(page.locator('h1')).toHaveText('First steps');
    await expect(page).toHaveTitle('First steps | Tea');
    const text = page.locator('.text');
    await expect(text.locator('p').first()).toContainText('Boil water and read on in the guide');
    await expect(text).not.toContainText('for nobody else');

    await expect(page.locator('.contents a')).toHaveText(['Boil the water', 'Pour it']);
    await expect(text.locator('h2#pour-it')).toHaveText('Pour it');

    await expect(text.locator('figure.code figcaption')).toHaveText('src/kettle.ts');
    await expect(text.locator('pre code .code-k')).toHaveText('const ');
    await expect(text.locator('pre code .code-k')).toHaveCSS('color', 'rgb(207, 34, 46)');
    await expect(text.locator('pre mark')).toHaveText('water(100);');
    await expect(text.locator('.callout-tip .callout-title')).toHaveText('Tip');
    await expect(text.locator('td')).toHaveText(['Green', '2']);
    await expect(text.locator('input[type=checkbox]').first()).toBeChecked();

    const image = text.locator('img');
    await expect(image).toHaveAttribute('width', '40');
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
  });

  test('the components in it work, and end with the page', async ({ page }) => {
    await open(page, '/docs/first-steps');
    const cups = page.locator('.text > * > button.cups');
    await expect(cups).toHaveText('Cups: 2');
    await expect(cups).toHaveCSS('color', 'rgb(0, 100, 0)');
    await cups.click();
    await expect(cups).toHaveText('Cups: 3');

    await expect(page.locator('.box-heading')).toHaveText('Remember');
    await expect(page.locator('.box > p')).toHaveText('Tea is hot. Here is Inside: 0 in a line.');
    await page.locator('.box button').click();
    await expect(page.locator('.box button')).toHaveText('Inside: 1');

    await page.getByRole('link', { name: 'About' }).click();
    await expect(page.locator('h1')).toHaveText('About us');
    await expect(page.locator('body')).toHaveAttribute('data-counter-ended', /^[13]$/);
  });

  test('a link to another text is a navigation in the app, to the heading it names', async ({ page }) => {
    await open(page, '/docs/first-steps');
    await page.evaluate(() => ((window as unknown as { __kept: boolean }).__kept = true));
    await page.getByRole('link', { name: 'the guide' }).click();
    await expect(page).toHaveURL(/\/docs\/guide\/leaves#green-tea$/);
    await expect(page.locator('h1').first()).toHaveText('Leaves');
    await page.locator('.own a').click();
    await expect(page.locator('h1').first()).toHaveText('First steps');
    expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
  });

  test('the same page opened again has a text of its own', async ({ page }) => {
    await open(page, '/docs/first-steps');
    await page.locator('.box button').click();
    await page.getByRole('link', { name: 'About' }).click();
    await expect(page.locator('h1')).toHaveText('About us');
    await page.goBack();
    await expect(page.locator('.box button')).toHaveText('Inside: 0');
  });

  test('a text that a signal gives makes way for the next one, and its components end', async ({ page }) => {
    await open(page, '/docs/guide/leaves');
    await expect(page.locator('.direct p')).toHaveText('Two minutes. Back to the first steps.');
    await expect(page.locator('article .text h2')).toHaveText('Green tea');
    await page.locator('.next').click();
    for (const place of ['article .text', '.direct']) {
      await expect(page.locator(`${place} h2`)).toHaveText(['Boil the water', 'Pour it']);
      await page.locator(`${place} > * > button.cups`).click();
      await expect(page.locator(`${place} > * > button.cups`)).toHaveText('Cups: 3');
    }
    await expect(page.locator('article h1')).toHaveText('First steps');
    await expect(page.locator('.own h2')).toHaveText('Green tea');
    await page.getByRole('link', { name: 'About' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-counter-ended', /^[03]$/);
  });

  test('one route shows the texts of a folder and of its folders, one that code made among the texts', async ({
    page,
  }) => {
    await open(page, '/docs/guide/brewing/gongfu');
    await expect(page.locator('h1').first()).toHaveText('Gongfu');
    await page.locator('.own').getByRole('link', { name: 'leaves' }).click();
    await expect(page).toHaveURL(/\/docs\/guide\/leaves$/);
    await expect(page.locator('h1').first()).toHaveText('Leaves');
    await page.goBack();
    await page.locator('.own').getByRole('link', { name: 'prices' }).click();
    await expect(page.locator('h1').first()).toHaveText('Prices');
    await expect(page.locator('tbody tr')).toHaveText([/Sencha\s*12/, /Oolong\s*18/]);
    await page.getByRole('link', { name: 'brew them' }).click();
    await expect(page.locator('h1').first()).toHaveText('Gongfu');
  });

  test('a page keeps its route when another text of the route is opened', async ({ page }) => {
    await open(page, '/blog');
    await page.getByRole('link', { name: 'The first cup' }).click();
    await expect(page.getByText('It was good.')).toBeVisible();
    await page.evaluate(() => history.pushState(null, '', '/blog/new-kettle'));
    await page.evaluate(() => dispatchEvent(new PopStateEvent('popstate')));
    await expect(page.locator('h1')).toHaveText('A new kettle');
    await expect(page.getByText('It boils in a minute.')).toBeVisible();
    await expect(page.getByText('It was good.')).toHaveCount(0);
  });

  test('a field of the front matter, and a text without one', async ({ page }) => {
    await open(page, '/about');
    await expect(page.locator('.category')).toHaveText('people');
    await open(page, '/blog/first-cup');
    await expect(page.locator('time')).toHaveText('2026-11-01');
    await expect(page.locator('.subtitle')).toHaveCount(0);
    await open(page, '/blog/new-kettle');
    await expect(page.locator('.subtitle')).toHaveText('Faster than before');
  });

  test('an address that no text has shows the notFound route', async ({ page }) => {
    await open(page, '/about');
    await page.getByRole('link', { name: 'Nothing' }).click();
    await expect(page.locator('h1')).toHaveText('Not here');
    await expect(page).toHaveTitle('Lost | Tea');
  });
});

test.describe('lists', () => {
  test('a folder in its order, and a blog with the newest first', async ({ page }) => {
    await open(page, '/docs');
    await expect(page.locator('.menu a')).toHaveText(['First steps', 'Leaves', 'Grüner Tee', 'Prices', 'Gongfu']);
    await expect(page.locator('h1')).toHaveText('The documents');
    // A name with a space and a letter that an address escapes
    await page.getByRole('link', { name: 'Grüner Tee' }).click();
    await expect(page.locator('h1')).toHaveText('Grüner Tee');
    await expect(page.getByText('Zwei Minuten.')).toBeVisible();
    await open(page, '/docs/Gr%C3%BCner%20Tee');
    await expect(page.locator('h1')).toHaveText('Grüner Tee');
    await page.getByRole('link', { name: 'Blog' }).click();
    await expect(page.locator('.posts a')).toHaveText([
      ...(isDevelopment() ? ['Not done yet'] : []),
      'A new kettle',
      'The first cup',
    ]);
    await page.getByRole('link', { name: 'The first cup' }).click();
    await expect(page.locator('h1')).toHaveText('The first cup');
  });
});

test.describe('the head', () => {
  const headOf = (page: Page) =>
    page.evaluate(() =>
      [
        ...document.head.querySelectorAll(
          'meta[name], meta[property], link[rel=canonical], link[type="text/markdown"], title',
        ),
      ]
        .map((tag) => tag.outerHTML.replace(/ data-[\w-]+(="[^"]*")?/g, ''))
        .sort(),
    );

  test('is the text’s own, the same from the file and after a navigation', async ({ page }) => {
    await open(page, '/blog/new-kettle');
    const opened = await headOf(page);
    expect(opened).toContain('<link rel="canonical" href="https://tea.example/blog/new-kettle">');
    expect(opened).toContain(
      '<link rel="alternate" type="text/markdown" href="https://tea.example/blog/new-kettle.md">',
    );
    expect(opened).toContain('<meta property="og:type" content="article">');
    expect(opened).toContain('<meta name="description" content="It boils">');

    await open(page, '/about');
    await page.getByRole('link', { name: 'Blog' }).click();
    await expect(page).toHaveTitle('Blog | Tea');
    await page.getByRole('link', { name: 'A new kettle' }).click();
    await expect(page).toHaveTitle('A new kettle | Tea');
    expect(await headOf(page)).toEqual(opened);
    // And a page without a text has none of it
    await page.getByRole('link', { name: 'Blog' }).click();
    await expect(page).toHaveTitle('Blog | Tea');
    expect((await headOf(page)).join('')).not.toContain('text/markdown');
  });
});

test.describe('a reader without scripts', () => {
  test('has the text on the page', async ({ browser, baseURL }) => {
    test.skip(isDevelopment(), 'A development build has one page.');
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${baseURL}/docs/first-steps`);
    await expect(page.locator('h1')).toHaveText('First steps');
    await expect(page.locator('pre code').first()).toContainText('const water = signal(20);');
    await expect(page.locator('p:has(em)')).toContainText('Tea is hot.');
    // Prerendered, with what the components show
    await expect(page.locator('button.cups')).toHaveCount(isPrerendered() ? 2 : 0);
    await context.close();
  });

  test('has each text as Markdown, a list of them, and a feed', async ({ request }) => {
    const copy = await (await request.get('/docs/first-steps.md')).text();
    expect(copy).toMatch(/^---\ntitle: "First steps"\n/);
    expect(copy).toContain('[the guide](https://tea.example/docs/guide/leaves.md#green-tea)');
    expect(copy).not.toContain('for nobody else');
    // A component stands there as it is written, and with what it shows once a build has seen that
    expect(copy).toContain('## Pour it\n\n<TeaCounter label="Cups" start={2} />\n\n');
    expect(copy).toContain(
      isPrerendered()
        ? '/>\n\n**Remember**\n\nTea is *hot*. Here is in a line.\n\n**With milk**\n\n' +
            'First the [tea](https://tea.example/docs/guide/leaves.md#green-tea).\n\n' +
            '**With lemon**\n\n```ts\nsqueeze(lemon);\n```\n\n| Tea   | Minutes |'
        : '<TeaBox heading="Remember">\n\nTea is _hot_. Here is <TeaCounter label="Inside" /> in a line.\n\n</TeaBox>',
    );
    const list = await (await request.get('/llms.txt')).text();
    expect(list).toContain('- [First steps](https://tea.example/docs/first-steps.md): Make your first cup');
    const whole = await (await request.get('/llms-full.txt')).text();
    expect(whole).toContain('Two minutes. Back to the');
    expect(whole.includes('**With lemon**')).toBe(isPrerendered());
    expect(await (await request.get('/feed.xml')).text()).toContain('<link>https://tea.example/blog/first-cup</link>');
    expect(list).toContain('- [Prices](https://tea.example/docs/prices.md)');
    if (!isDevelopment()) expect(list).not.toContain('unfinished');
    expect(await (await request.get('/docs/Gr%C3%BCner%20Tee.md')).text()).toContain('Zwei Minuten.');

    // Of a page made of components, what a build with --prerender has seen on it
    expect(list).toContain(`(https://tea.example/tour${isPrerendered() ? '.md' : ''}): A page without a text`);
    if (!isPrerendered()) return;
    const tour = await (await request.get('/tour.md')).text();
    expect(tour).toBe(
      '---\ntitle: "The tour"\ndescription: "A page without a text"\nurl: https://tea.example/tour\n---\n\n' +
        '# The *tour*\n\nTea in 3 leaves, **made** with `signal()`.\n\n' +
        '## [First steps](https://tea.example/docs/first-steps.md)\n\nMake a cup.\n',
    );
    expect(await (await request.get('/tour')).text()).toContain(
      '<link rel="alternate" type="text/markdown" href="https://tea.example/tour.md">',
    );
  });
});

test.describe('a page as Markdown', () => {
  const markdownOf = async (page: Page, body: string): Promise<string> => {
    await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html>${body}` }));
    await page.goto('http://page.test/a/b');
    return page.evaluate(`(${pageMarkdown.toString()})('https://x.example')`);
  };

  test('headings, lists, tables, code, quotes, images and links', async ({ page }) => {
    const text = await markdownOf(
      page,
      `<main><h1>One  <b>two</b></h1><p>A&nbsp;<i> b </i>*c* <a href="/x">d</a> <a href="e f">g</a><br>h <a href="#i">j</a></p>
      <ul><li>a<ul><li>b</li></ul></li><li><p>c</p></li></ul><ol start="3"><li>d</li><li>e</li></ol>
      <table><tr><th>k</th><th>l</th></tr><tr><td>m|n</td><td><p>o</p><p>p</p></td></tr></table>
      <pre><code class="language-ts">const a = \`\`;\n\n  b();\n</code></pre>
      <blockquote><p>q</p><p>r</p></blockquote><hr><img src="s.png" alt="t"><img src="u.png" alt="">
      <p>1. no list</p><p># no heading</p><dl><dt>v</dt><dd>w</dd></dl></main>`,
    );
    expect(text).toBe(
      [
        '# One **two**',
        'A *b* \\*c\\* [d](https://x.example/x) [g](https://x.example/a/e%20f)\\\nh j',
        '- a\n  - b\n- c',
        '3. d\n4. e',
        '| k | l |\n| --- | --- |\n| m\\|n | o p |',
        '```ts\nconst a = ``;\n\n  b();\n```',
        '> q\n>\n> r',
        '---',
        '![t](https://x.example/a/s.png)',
        '1\\. no list',
        '\\# no heading',
        '**v**',
        'w',
      ].join('\n\n'),
    );
  });

  test('without what is about the site, what cannot be used, and what is not shown', async ({ page }) => {
    const text = await markdownOf(
      page,
      `<style>.gone { display: none } .row { display: flex }</style>
      <header>Site</header><nav><a href="/">Home</a></nav>
      <site-shell><article><header><h2>Post</h2></header><div class="row"><span>a</span><span>b</span></div>
      <button>Press</button><input value="x"><p class="gone">c</p><p hidden>d</p><svg><text>e</text></svg></article></site-shell>
      <footer>Foot</footer><script>f</script>`,
    );
    expect(text).toBe('## Post\n\na\n\nb');
  });

  test('with every panel of its tabs, each under its name', async ({ page }) => {
    const text = await markdownOf(
      page,
      `<main><div role="tablist"><a role="tab" id="one" href="#x">np<b>m</b></a><button role="tab" id="two">bun</button></div>
      <div role="tabpanel" aria-labelledby="one"><pre>npm i</pre></div>
      <div role="tabpanel" aria-labelledby="two" hidden><pre>bun i</pre><p hidden>no</p></div>
      <div role="tabpanel" hidden>Without a name</div><div role="tabpanel" aria-label="Empty"></div></main>`,
    );
    expect(text).toBe('**npm**\n\n```\nnpm i\n```\n\n**bun**\n\n```\nbun i\n```\n\nWithout a name');
  });
});

test('thane dev shows a changed text, says what is wrong with it, and answers an agent with Markdown', async ({
  page,
  request,
}) => {
  test.skip(!isDevelopment(), 'The dev server is covered once, in chromium.');
  test.setTimeout(60_000);
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const app = resolve(repoRoot, 'e2e', '.build', 'content-src');
  const port = (process.env.E2E_PORT_BASE ? Number(process.env.E2E_PORT_BASE) : 4173) + 147;
  rmSync(app, { recursive: true, force: true });
  cpSync(resolve(repoRoot, 'e2e', 'content-app'), app, { recursive: true });
  const text = resolve(app, 'content', 'about.md');
  const original = readFileSync(text, 'utf8');
  const change = (from: string, to: string): void => writeFileSync(text, original.replace(from, to));

  const child = spawn(
    'bun',
    [
      './dist/compiler/cli/thane.js',
      'dev',
      ...['--entry', './e2e/.build/content-src/main.ts', '--html', './e2e/.build/content-src/index.html'],
      ...['--out', './e2e/.build/content-dev', '--port', String(port)],
    ],
    { cwd: repoRoot, stdio: 'pipe' },
  );
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => (output += chunk));
  }
  try {
    await expect.poll(() => output, { timeout: 30_000 }).toContain(`Server running at http://localhost:${port}/`);
    const address = `http://localhost:${port}/about`;
    await page.goto(address);
    await expect(page.getByText('We drink tea.')).toBeVisible();

    change('We drink tea.', 'We drink a lot of tea.');
    await expect(page.getByText('We drink a lot of tea.')).toBeVisible({ timeout: 15_000 });

    const asked = await request.get(address, { headers: { Accept: 'text/markdown, text/html;q=0.8' } });
    expect(asked.headers()['content-type']).toContain('text/markdown');
    expect(asked.headers()['vary']).toContain('Accept');
    expect(await asked.text()).toContain('We drink a lot of tea.');
    const browsed = await request.get(address, { headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } });
    expect(browsed.headers()['content-type']).toContain('text/html');

    change('We drink tea.', 'See [the leaves](docs/guide/leave.md).');
    await expect.poll(() => output, { timeout: 15_000 }).toContain('THANE442');
    change('We drink tea.', 'We drink tea again.');
    await expect(page.getByText('We drink tea again.')).toBeVisible({ timeout: 15_000 });

    // A text that the build file makes follows what it was made from
    await page.goto(`http://localhost:${port}/docs/prices`);
    await expect(page.locator('tbody tr')).toHaveCount(2);
    writeFileSync(resolve(app, 'prices.json'), '{ "Sencha": 12, "Oolong": 18, "Matcha": 30 }');
    await expect(page.locator('tbody tr')).toHaveCount(3, { timeout: 15_000 });

    // One that the build file reads itself is built once for a change, as the build file has made it
    const buildFile = readFileSync(resolve(app, 'build.ts'), 'utf8');
    const about = "'about.md': filesIn('content/about.md')[0]!.text.replace('tea', 'green tea'),";
    writeFileSync(resolve(app, 'build.ts'), buildFile.replace('texts: {', `texts: { ${about}`));
    await page.goto(address);
    await expect(page.getByText('We drink green tea again.')).toBeVisible({ timeout: 15_000 });
    const builds = (): number => output.split('TOTAL BUNDLE SIZE').length;
    // Until it is still: a build that began while the file was written is followed by another
    let before = 0;
    await expect.poll(() => before === (before = builds()), { intervals: [1500] }).toBe(true);
    change('We drink tea.', 'We drink old tea.');
    await expect(page.getByText('We drink old green tea.')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    expect(builds()).toBe(before + 1);
  } finally {
    child.kill();
  }
});
