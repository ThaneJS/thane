/**
 * The components that the app's texts use, each by its name with what loads it. A build puts a module in the place of
 * this one that imports them (compiler/content/plugin.ts).
 *
 * @internal
 */
import type { ComponentRef } from './component.js';

export const components: Readonly<Record<string, () => Promise<ComponentRef>>> = {};
