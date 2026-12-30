/** The size of an image, which a page keeps free for it until it has loaded */
import type { Size } from './render.js';

const known = new Map<string, { modified: number; size: Size | undefined }>();

/** The size an SVG file says it has: its own, or that of its `viewBox` */
const svgSize = (source: string): Size | undefined => {
  const tag = /<svg\b[^>]*>/i.exec(source)?.[0] ?? '';
  const number = (name: string): number =>
    Number(new RegExp(`\\s${name}\\s*=\\s*["'](\\d+(?:\\.\\d+)?)(?:px)?["']`).exec(tag)?.[1]);
  const own = { width: number('width'), height: number('height') };
  if (own.width > 0 && own.height > 0) return { width: Math.round(own.width), height: Math.round(own.height) };
  const box = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
  const [width, height] = [Math.round(Number(box?.[1])), Math.round(Number(box?.[2]))];
  return width > 0 && height > 0 ? { width, height } : undefined;
};

/** The size of the image in a file; undefined for one that cannot be read, and for a file that is no image */
export const sizeOf = async (file: string): Promise<Size | undefined> => {
  const { lastModified: modified } = Bun.file(file);
  const before = known.get(file);
  if (before?.modified === modified) return before.size;
  let size: Size | undefined;
  try {
    if (/\.svg$/i.test(file)) size = svgSize(await Bun.file(file).text());
    else {
      const { width, height } = await new Bun.Image(file).metadata();
      size = { width, height };
    }
  } catch {
    // The browser finds out as the image loads
  }
  known.set(file, { modified, size });
  return size;
};
