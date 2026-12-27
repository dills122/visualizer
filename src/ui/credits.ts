export type Part = string | { text: string; href: string };
export interface Block { kind: 'item' | 'text'; parts: Part[] }

/** Reads the little Markdown that CREDITS.md uses: paragraphs, list items, links and bold, which is dropped. */
export function parseCredits(markdown: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of markdown.split(/\n\s*\n|\n(?=- )/)) {
    const line = chunk.trim().replace(/\s*\n\s*/g, ' ').replaceAll('**', '');
    if (!line || line.startsWith('#')) continue;
    const item = line.startsWith('- ');
    const parts: Part[] = [];
    let at = 0;
    const body = item ? line.slice(2) : line;
    for (const m of body.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
      if (m.index > at) parts.push(body.slice(at, m.index));
      parts.push({ text: m[1], href: m[2] });
      at = m.index + m[0].length;
    }
    if (at < body.length) parts.push(body.slice(at));
    blocks.push({ kind: item ? 'item' : 'text', parts });
  }
  return blocks;
}
