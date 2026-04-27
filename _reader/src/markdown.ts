export interface HeadingItem {
  id: string;
  level: number;
  text: string;
}

export function extractHeadings(markdown: string): HeadingItem[] {
  const headings: HeadingItem[] = [];
  const counts = new Map<string, number>();
  let inFence = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }

    const match = line.match(/^(#{1,4})\s+(.+?)\s*#*\s*$/);
    if (!match) {
      continue;
    }

    const text = stripInlineMarkdown(match[2]);
    headings.push({
      id: uniqueSlug(text, counts),
      level: match[1].length,
      text
    });
  }

  return headings;
}

export function titleFromFileName(name: string): string {
  return name.replace(/\.md$/i, "").replace(/_/g, " ");
}

export function compactPath(path: string): string {
  return path
    .split("/")
    .map((part) => titleFromFileName(part))
    .join(" / ");
}

export function noteComparable(note: {
  noteMarkdown: string;
  todos: Array<{ id: string; text: string; done: boolean }>;
  tags: string[];
  status: string;
}): string {
  return JSON.stringify({
    noteMarkdown: note.noteMarkdown,
    todos: note.todos,
    tags: note.tags,
    status: note.status
  });
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_~[\]()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function uniqueSlug(text: string, counts: Map<string, number>): string {
  const base = slugify(text);
  const count = counts.get(base) ?? 0;
  counts.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

  return slug || "section";
}
