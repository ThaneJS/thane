/**
 * `thane build --prerender`: after the build, each page it wrote is opened in a browser, and written again with
 * the content the app showed on it (page.ts). The pages are served from the output folder on this machine alone,
 * and the browser reaches nothing else: what the app asks a server for (its API, another site, a WebSocket) is
 * left without an answer, so a page is written as the app shows it while its data loads, and a build calls no
 * backend.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { minifyStylesheet } from '../../bundler.js';
import type { HeadTag } from '../../../runtime/router-head.js';
import { markdownAddress } from '../../content/content.js';
import { listedAddress } from '../../plugins/post-build-processor/sitemap.js';
import { withHead } from '../../plugins/router-typegen/route-head.js';
import { getContentType, resolveRequestPath } from '../../utils/index.js';
import { findBrowser, launchBrowser, NO_BROWSER, NoAnswer, type Browser } from './browser.js';
import { pageMarkdown } from './page-markdown.js';
import { HAS_STARTED, prerenderedPage, READ_PAGE, verdict, type Snapshot } from './page.js';

/** One page of the build: a route without parameters, or the one page of an app without routes */
export interface PrerenderPage {
  /** The route's path: `/about` */
  route: string;
  /** The page's file, from the output folder: `about/index.html` */
  file: string;
  /** The tags the build wrote into the file's head, from what the route table says of the route */
  tags?: readonly HeadTag[] | undefined;
  /** What stands before the route in the page's address, `https://example.com`, for one that is asked for as Markdown */
  markdownFrom?: string | undefined;
  /** The same for a page whose text has components: what each of them shows is asked for as Markdown */
  partsFrom?: string | undefined;
}

export interface PrerenderOptions {
  distDir: string;
  /** The path the app is deployed under: `/`, or `/docs/` */
  base: string;
  pages: PrerenderPage[];
  /** The app's public folder has a `200.html` of its own, which stays */
  ownFallback?: boolean | undefined;
}

export interface PrerenderResult {
  /** The files written with their content */
  written: string[];
  /** What the build's user should know: a page left as it was and why, a request left without an answer */
  notes: string[];
  /** The tags of the head of each file, as written; null for a page that shows another one to who opens it */
  tags: Map<string, readonly HeadTag[] | null>;
  /** The page of each file written that was asked for as Markdown, and that a search engine may list */
  markdown: Map<string, { title: string; text: string }>;
  /** What the components in the text of each file written show, as Markdown, for the pages that were asked for it */
  parts: Map<string, readonly string[]>;
}

/** The page a host serves for the paths without a page of their own (a route with a parameter): the plain one */
export const FALLBACK_PAGE = '200.html';

/** How long a page gets to come to rest, and how long without a request counts as rest */
const SETTLE_TIMEOUT = 20_000;
const QUIET = 300;

/**
 * How many pages are open at once. A page spends most of its time at rest, so two for each core keep a machine
 * busy; more would leave a page waiting for a core so long that it looks at rest
 */
export const pagesAtOnce = (cores: number): number => Math.min(16, Math.max(4, cores * 2));

/** How many times a page is opened when files of the site do not arrive, and how long it waits before each */
const VISITS = 3;
const VISIT_PAUSE = 500;

/**
 * Run in each opened page, and in each of its workers, before its own scripts: what would reach a server past the
 * requests the build holds gets no answer, as such a request. A `WebSocket` never opens. A service worker and a
 * shared worker live outside the page, where the build does not see their requests: a service worker's
 * registration never settles, and a shared worker never starts.
 */
const HELD_BACK = `(() => {
  class WebSocket extends EventTarget {
    constructor(url) {
      super();
      this.url = String(url);
      this.readyState = 0;
      this.protocol = '';
      this.extensions = '';
      this.bufferedAmount = 0;
      this.binaryType = 'blob';
      this.onopen = this.onmessage = this.onerror = this.onclose = null;
    }
    send() {}
    close() {}
  }
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach((name, value) => {
    Object.defineProperty(WebSocket, name, { value, enumerable: true });
    Object.defineProperty(WebSocket.prototype, name, { value, enumerable: true });
  });
  Object.defineProperty(globalThis, 'WebSocket', { value: WebSocket, writable: true, configurable: true });
  if (typeof ServiceWorkerContainer !== 'undefined') {
    ServiceWorkerContainer.prototype.register = function register() {
      return new Promise(() => {});
    };
  }
  if (typeof SharedWorker !== 'undefined') {
    class SharedWorker extends EventTarget {
      constructor() {
        super();
        this.port = new MessageChannel().port1;
        this.onerror = null;
      }
    }
    Object.defineProperty(globalThis, 'SharedWorker', { value: SharedWorker, writable: true, configurable: true });
  }
})()`;

/** The file of the output folder a path of the site is, or undefined: `/about` is `about/index.html` */
export const fileAt = (distDir: string, base: string, pathname: string): string | undefined => {
  const prefix = base.replace(/\/+$/, '');
  if (prefix && pathname !== prefix && !pathname.startsWith(prefix + '/')) return undefined;
  const requested = resolveRequestPath(distDir, pathname.slice(prefix.length) || '/');
  if (!requested) return undefined;
  for (const file of [requested, join(requested, 'index.html')]) {
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return undefined;
};

/** Serves the output folder to the build's browser, on this machine alone */
const serveFolder = async (distDir: string, base: string): Promise<{ origin: string; close(): Promise<void> }> => {
  const server: Server = createServer((request, response) => {
    const file = fileAt(distDir, base, new URL(request.url ?? '/', 'http://localhost').pathname);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': getContentType(file), 'Cache-Control': 'no-store' });
    response.end(readFileSync(file));
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((closed) => {
        server.closeAllConnections();
        server.close(() => closed());
      }),
  };
};

/** What one visit of a page gave */
interface Visit {
  /** What was read, unless the page stopped answering */
  snapshot?: Snapshot;
  notes: string[];
  /** The site's own files that did not arrive, each with the browser's error */
  missing: Map<string, string>;
}

/** The workers of a page are attached to it, and wait before their first script until the build lets them go */
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };

/**
 * Tells the page that a build has it open, as a browser tells one that it loads ahead of a visit. An app can wait there
 * with an animation or a frame, and a script that counts visitors does so by itself.
 */
const PRERENDERING = `Object.defineProperty(Document.prototype, 'prerendering', { configurable: true, get: () => true });`;

/**
 * Opens one page in the browser, waits until its app has started and it has come to rest, and reads it. A dialog
 * the page opens is closed at once. A page that stops answering the browser (a script that does not end, a request
 * it waits for without going on) gives no snapshot: it stays as the build wrote it, and a note says so.
 */
const readPage = async (
  browser: Browser,
  origin: string,
  path: string,
  isFile: (pathname: string) => boolean,
  { markdownFrom, partsFrom }: PrerenderPage,
): Promise<Visit> => {
  const notes: string[] = [];
  const missing = new Map<string, string>();
  const tab = await browser.newTab();
  try {
    /** The page's requests that have not ended, each with its address, but for those held without an answer */
    const running = new Map<string, string>();
    /** The addresses held without an answer */
    const held = new Set<string>();
    /** The workers the page started, by the request of each one's script, which bears the worker's id */
    const workers = new Set<string>();
    const unanswered = new Set<string>();
    let loaded = false;
    let threw = false;
    let lastChange = Date.now();

    tab.on('Page.loadEventFired', () => {
      loaded = true;
      lastChange = Date.now();
    });
    const ended = ({ requestId }: { requestId: string }): void => {
      if (running.delete(requestId)) lastChange = Date.now();
    };
    tab.on('Network.requestWillBeSent', ({ requestId, request }: { requestId: string; request: { url: string } }) => {
      if (!held.has(request.url) && !workers.has(requestId)) running.set(requestId, request.url);
      lastChange = Date.now();
    });
    tab.on('Network.loadingFinished', ended);
    // A worker's script is loaded on the worker's own side, which reports its end there: the request has done
    // its part here once the worker is there (it is, also when its script fails to load)
    tab.on(
      'Target.attachedToTarget',
      ({ sessionId, targetInfo }: { sessionId: string; targetInfo: { targetId: string; type: string } }) => {
        workers.add(targetInfo.targetId);
        ended({ requestId: targetInfo.targetId });
        // A worker waits until it has what the page has (HELD_BACK), and its own workers are attached as it is
        void (async () => {
          try {
            if (targetInfo.type === 'worker') {
              await tab.send('Runtime.evaluate', { expression: HELD_BACK }, sessionId);
            }
            await tab.send('Target.setAutoAttach', AUTO_ATTACH, sessionId);
          } finally {
            await tab.send('Runtime.runIfWaitingForDebugger', {}, sessionId);
          }
        })().catch(() => undefined);
      },
    );
    // The page counts as loaded without a file that did not arrive, be it the app's own script. A machine that has
    // many pages open can fail so for a moment. What the page gave up itself, or may not load, is no such failure
    tab.on(
      'Network.loadingFailed',
      (failure: {
        requestId: string;
        errorText: string;
        canceled?: boolean;
        blockedReason?: string;
        corsErrorStatus?: unknown;
      }) => {
        const address = running.get(failure.requestId);
        if (
          address?.startsWith(origin + '/') &&
          !failure.canceled &&
          !failure.blockedReason &&
          !failure.corsErrorStatus
        ) {
          missing.set(new URL(address).pathname, failure.errorText);
        }
        ended(failure);
      },
    );
    tab.on('Runtime.exceptionThrown', ({ exceptionDetails }: { exceptionDetails: any }) => {
      threw = true;
      const text = exceptionDetails?.exception?.description ?? exceptionDetails?.text ?? 'an error';
      notes.push(`${path}: the page threw while the build had it open: ${String(text).split('\n')[0]}`);
    });
    // A dialog stops the page until it is answered: no one is there to answer it but the build
    tab.on('Page.javascriptDialogOpening', ({ type, message }: { type: string; message: string }) => {
      if (type !== 'beforeunload') {
        notes.push(`${path}: the page opened a dialog (${type} ${JSON.stringify(message)}), which the build closed`);
      }
      void tab.send('Page.handleJavaScriptDialog', { accept: type === 'beforeunload' }).catch(() => undefined);
    });
    tab.on(
      'Fetch.requestPaused',
      (paused: { requestId: string; networkId?: string; resourceType: string; request: { url: string } }) => {
        const url = new URL(paused.request.url);
        const own = url.origin === origin;
        const asked = /^(XHR|Fetch|EventSource)$/.test(paused.resourceType);
        lastChange = Date.now();
        if (/^(data|blob|about):$/.test(url.protocol) || (own && (!asked || isFile(url.pathname)))) {
          void tab.send('Fetch.continueRequest', { requestId: paused.requestId }).catch(() => undefined);
        } else if (asked) {
          // What the app asks a server for stays without an answer: the page is read while that data loads.
          // Held by its address, and not by its id: a request to another origin is stopped at its preflight,
          // which has an id of its own, and the request that waits for it would count as running to the limit
          unanswered.add(own ? url.pathname : url.origin);
          held.add(paused.request.url);
          for (const [id, address] of running) if (address === paused.request.url) running.delete(id);
        } else {
          // Another site's script, stylesheet, font or image: the page loads without it
          void tab
            .send('Fetch.failRequest', { requestId: paused.requestId, errorReason: 'BlockedByClient' })
            .catch(() => undefined);
        }
      },
    );

    await tab.send('Page.enable');
    await tab.send('Runtime.enable');
    await tab.send('Network.enable');
    await tab.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await tab.send('Target.setAutoAttach', AUTO_ATTACH);
    await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: HELD_BACK });
    await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: PRERENDERING });
    await tab.send('Page.navigate', { url: origin + path });

    const opened = Date.now();
    /** The page came to rest before its app had started: once the app is there, the page has to rest again */
    let early = false;
    for (;;) {
      // The build has failed on another page, and closed the browser
      if (tab.lost) throw tab.lost;
      if (loaded && running.size === 0 && Date.now() - lastChange >= QUIET) {
        const { result } = await tab.send('Runtime.evaluate', { expression: HAS_STARTED, returnByValue: true });
        if (result.value === true) {
          if (!early) break;
          early = false;
          lastChange = Date.now();
        } else {
          early = true;
          // Nothing is left to wait for: the script failed, or waits for an answer that no build gives
          if (threw || missing.size > 0 || unanswered.size > 0) break;
        }
      }
      if (Date.now() - opened > SETTLE_TIMEOUT) {
        // An app that has not started is a note of its own (see verdict)
        if (early) break;
        const waiting = [
          ...new Set([...running.values()].map((address) => address.replace(/^(data:[^;,]*).*$/s, '$1…'))),
        ];
        const named =
          waiting.length > 0 ? ` (${waiting.slice(0, 3).join(', ')}${waiting.length > 3 ? ', …' : ''})` : '';
        notes.push(`${path}: still loading after ${SETTLE_TIMEOUT / 1000} s${named}, and read as it was then`);
        break;
      }
      await Bun.sleep(25);
    }

    const { result, exceptionDetails } = await tab.send('Runtime.evaluate', {
      expression: READ_PAGE,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`--prerender could not read ${path}: ${exceptionDetails.text}`);
    const snapshot = JSON.parse(result.value as string) as Snapshot;
    const from = markdownFrom ?? partsFrom;
    if (from !== undefined && snapshot.started) {
      const { result: text } = await tab.send('Runtime.evaluate', {
        expression: `(${pageMarkdown.toString()})(${JSON.stringify(from)}, ${markdownFrom === undefined})`,
        returnByValue: true,
      });
      if (typeof text.value === 'string') snapshot.markdown = text.value;
      else if (Array.isArray(text.value)) snapshot.parts = text.value as string[];
    }
    if (unanswered.size > 0) {
      const read = snapshot.started ? 'written' : 'read';
      notes.push(`${path}: ${read} while it waits for ${[...unanswered].sort().join(', ')} (a build asks no server)`);
    }
    return { snapshot, notes, missing };
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
    notes.push(
      `${path}: left as it was, as the page stopped answering (${error.message}): a script that does not end, ` +
        `or one that waits for a request without going on`,
    );
    return { notes, missing };
  } finally {
    await tab.close();
  }
};

/**
 * Reads a page (readPage), and opens it again when files of the site did not arrive: such a page may have no app, or
 * its error page. Only the last visit counts. A file that is still missing then is named in a note.
 */
const visitPage = async (...page: Parameters<typeof readPage>): Promise<Visit> => {
  const [, , path] = page;
  for (let visit = 1; ; visit++) {
    const result = await readPage(...page);
    if (result.missing.size === 0) return result;
    if (visit === VISITS) {
      const files = [...result.missing].map(([file, error]) => `${file} (${error})`).join(', ');
      result.notes.push(`${path}: opened ${VISITS} times, and did not get ${files}`);
      return result;
    }
    await Bun.sleep(VISIT_PAUSE);
  }
};

/**
 * Runs `job` over `items`, a few at a time, and gives the results in the items' order. At the first job that
 * fails, `stop` is called and no job starts; once the jobs under way have ended, that first failure is thrown.
 */
const inTurns = async <T, R>(
  items: T[],
  atOnce: number,
  job: (item: T) => Promise<R>,
  stop: () => void,
): Promise<R[]> => {
  const results: R[] = [];
  let next = 0;
  let failure: { error: unknown } | undefined;
  const worker = async (): Promise<void> => {
    while (next < items.length && !failure) {
      const index = next++;
      try {
        results[index] = await job(items[index]!);
      } catch (error) {
        if (failure) continue;
        failure = { error };
        stop();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  if (failure) throw failure.error;
  return results;
};

/**
 * Writes each page of the build with the content the app shows on it. Every page is read before one is written,
 * so that each is opened as the build left it. A page the app left when it was opened (a guard, a redirect), did
 * not start on, or showed its notFound or error page on, stays as it was (see verdict), and so does one without
 * a `<body>`. The plain page is kept as `200.html`, for a host to serve for the paths that have no page.
 *
 * @throws when the machine has no browser, or the browser cannot be started
 */
export const prerender = async (options: PrerenderOptions): Promise<PrerenderResult> => {
  const { distDir, pages } = options;
  const basePath = options.base.replace(/\/+$/, '');
  const executable = findBrowser();
  if (!executable) throw new Error(NO_BROWSER);

  const plain = new Map(pages.map((page) => [page.file, readFileSync(join(distDir, page.file), 'utf8')]));
  const notes: string[] = [];
  const server = await serveFolder(distDir, options.base);
  let visits: Visit[];
  try {
    const browser = await launchBrowser(executable, server.origin);
    try {
      const isFile = (pathname: string): boolean => fileAt(distDir, options.base, pathname) !== undefined;
      // A page that fails the build ends the browser, and with it the reads of the others
      visits = await inTurns(
        pages,
        pagesAtOnce(availableParallelism()),
        (page) => visitPage(browser, server.origin, basePath + page.route, isFile, page),
        () => void browser.close(),
      );
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }

  // A stylesheet that goes into a page goes minified, as the build's own output is
  const sheets = new Map<string, string>();
  for (const name of readdirSync(distDir, { recursive: true, encoding: 'utf8' })) {
    if (!/\.css$/i.test(name)) continue;
    const file = resolve(distDir, name);
    // A stylesheet the bundler does not read goes in as it is
    sheets.set(file, await minifyStylesheet(file).catch(() => readFileSync(file, 'utf8')));
  }
  const read = (path: string): string | undefined => {
    const file = fileAt(distDir, options.base, path);
    if (!file || !/\.css$/i.test(file)) return undefined;
    // Windows finds a file under a name in another case than the folder lists it by
    return sheets.get(file) ?? readFileSync(file, 'utf8');
  };
  const written: string[] = [];
  const tags: PrerenderResult['tags'] = new Map();
  const markdown: PrerenderResult['markdown'] = new Map();
  const parts: PrerenderResult['parts'] = new Map();
  const keptStylesheets = new Set<string>();
  for (const [index, page] of pages.entries()) {
    const { snapshot, notes: said } = visits[index]!;
    const path = basePath + page.route;
    notes.push(...said);
    if (!snapshot) continue;
    const { write, note, elsewhere } = verdict(snapshot, path);
    if (note) notes.push(note);
    if (elsewhere) tags.set(page.file, null);
    if (!write) continue;
    // The head the page has with the app on it: a title from loaded data is not in the route table
    const head = { title: snapshot.title || undefined, tags: [...(snapshot.tags ?? page.tags ?? [])] };
    if (snapshot.markdown && listedAddress(head.tags, page.markdownFrom + page.route)) {
      markdown.set(page.file, { title: snapshot.title, text: snapshot.markdown });
      const href = page.markdownFrom + markdownAddress(page.route);
      head.tags.push({ link: { rel: 'alternate', type: 'text/markdown', href } });
    }
    const html = withHead(plain.get(page.file)!, head, page.tags);
    const result = prerenderedPage(html, snapshot, path, read);
    if (!result) {
      notes.push(`${path}: left as it was, as its page has no <head> and <body> to write the content into`);
      continue;
    }
    for (const sheet of result.kept) keptStylesheets.add(sheet);
    await writeFile(join(distDir, page.file), result.html, 'utf8');
    written.push(page.file);
    tags.set(page.file, head.tags);
    if (snapshot.parts) parts.set(page.file, snapshot.parts);
  }
  for (const sheet of keptStylesheets) {
    notes.push(`${sheet}: too large to go into each page, so the pages wait for it before they paint`);
  }

  // The root page as the build wrote it, for the paths without a page of their own. It is written also when the
  // root page stays as it was (a redirect from `/`): a host is told to serve it, so it is always there
  const root = plain.get('index.html');
  if (root !== undefined && !options.ownFallback) await writeFile(join(distDir, FALLBACK_PAGE), root, 'utf8');
  return { written, notes, tags, markdown, parts };
};
