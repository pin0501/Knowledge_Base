import express from "express";
import type { NextFunction, Request, Response } from "express";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

type NoteStatus = "unread" | "reading" | "done" | "review";

interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

interface NoteData {
  noteMarkdown: string;
  todos: TodoItem[];
  tags: string[];
  status: NoteStatus;
  updatedAt: string | null;
}

interface TreeNode {
  id: string;
  type: "topic" | "section" | "doc";
  name: string;
  path: string;
  children?: TreeNode[];
  status?: NoteStatus;
  hasNote?: boolean;
}

interface DirectoryEntry {
  name: string;
  fullPath: string;
  kind: "directory" | "file";
}

class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const app = express();
const port = Number(process.env.API_PORT ?? 4174);
const knowledgeRoot = path.resolve(process.env.KB_ROOT ?? path.join(process.cwd(), ".."));
const notesRoot = path.join(knowledgeRoot, "_notes");
const revisionsRoot = path.join(notesRoot, "revisions");
const readerRoot = path.join(knowledgeRoot, "_reader");
const reservedRootNames = new Set(["_reader", "_notes"]);
const allowedStatuses = new Set<NoteStatus>(["unread", "reading", "done", "review"]);

app.use(express.json({ limit: "10mb" }));
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,PUT,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get("/api/tree", async (_req, res, next) => {
  try {
    const entries = await readVisibleEntries(knowledgeRoot);
    const topics = entries.filter((entry) => entry.kind === "directory");
    const tree = await Promise.all(
      topics.map((entry) => buildDirectoryNode(entry.fullPath, entry.name, "topic"))
    );

    res.json({
      root: knowledgeRoot,
      tree,
      documentsCount: countDocuments(tree),
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/doc", async (req, res, next) => {
  try {
    const requestedPath = req.query.path;
    const docPath = resolveMarkdownPath(requestedPath);
    await ensureReadableFile(docPath.fullPath);
    const content = await fs.readFile(docPath.fullPath, "utf8");
    const note = await readNoteForDoc(docPath.relativePath);

    res.json({
      path: docPath.relativePath,
      title: firstHeading(content) ?? titleFromFileName(docPath.relativePath),
      content,
      note
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/doc", async (req, res, next) => {
  try {
    const body = req.body as { path?: unknown; content?: unknown };
    if (typeof body.content !== "string") {
      throw new HttpError(400, "Markdown content must be a string.");
    }

    const docPath = resolveMarkdownPath(body.path);
    await ensureReadableFile(docPath.fullPath);
    const currentContent = await fs.readFile(docPath.fullPath, "utf8");
    let revisionPath: string | null = null;

    if (currentContent !== body.content) {
      revisionPath = await writeRevision(docPath.relativePath, currentContent);
      await fs.writeFile(docPath.fullPath, body.content, "utf8");
    }

    res.json({
      ok: true,
      path: docPath.relativePath,
      revisionPath,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/note", async (req, res, next) => {
  try {
    const body = req.body as { path?: unknown; note?: unknown };
    const docPath = resolveMarkdownPath(body.path);
    await ensureReadableFile(docPath.fullPath);
    const note = normalizeNote(body.note);
    const notePath = notePathForDoc(docPath.relativePath);

    await fs.mkdir(path.dirname(notePath.fullPath), { recursive: true });
    await fs.writeFile(notePath.fullPath, `${JSON.stringify(note, null, 2)}\n`, "utf8");

    res.json({
      ok: true,
      path: docPath.relativePath,
      note
    });
  } catch (error) {
    next(error);
  }
});

const distDir = path.join(readerRoot, "dist");
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, "index.html"));
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = error instanceof HttpError ? error.status : 500;
  const message = error instanceof Error ? error.message : "Unexpected server error.";
  res.status(status).json({ error: message });
});

app.listen(port, "127.0.0.1", () => {
  console.log(`Knowledge Base API listening at http://127.0.0.1:${port}`);
  console.log(`Knowledge root: ${knowledgeRoot}`);
});

async function buildDirectoryNode(
  absoluteDirectory: string,
  relativeDirectory: string,
  type: "topic" | "section"
): Promise<TreeNode> {
  const entries = await readVisibleEntries(absoluteDirectory);
  const children: TreeNode[] = [];

  for (const entry of entries) {
    const childRelativePath = toPosixPath(path.join(relativeDirectory, entry.name));
    if (entry.kind === "directory") {
      children.push(await buildDirectoryNode(entry.fullPath, childRelativePath, "section"));
    } else if (entry.name.toLowerCase().endsWith(".md")) {
      const note = await readNoteForDoc(childRelativePath);
      children.push({
        id: childRelativePath,
        type: "doc",
        name: entry.name,
        path: childRelativePath,
        status: note.status,
        hasNote: Boolean(
          note.noteMarkdown.trim() ||
            note.tags.length > 0 ||
            note.todos.some((todo) => todo.text.trim())
        )
      });
    }
  }

  return {
    id: relativeDirectory,
    type,
    name: path.basename(relativeDirectory),
    path: relativeDirectory,
    children
  };
}

async function readVisibleEntries(directory: string): Promise<DirectoryEntry[]> {
  const dirents = await fs.readdir(directory, { withFileTypes: true });
  const entries: DirectoryEntry[] = [];

  for (const dirent of dirents) {
    if (dirent.name.startsWith(".") || reservedRootNames.has(dirent.name)) {
      continue;
    }

    const fullPath = path.join(directory, dirent.name);
    const stat = await fs.stat(fullPath).catch(() => null);
    if (!stat) {
      continue;
    }

    if (stat.isDirectory()) {
      entries.push({ name: dirent.name, fullPath, kind: "directory" });
    } else if (stat.isFile() && dirent.name.toLowerCase().endsWith(".md")) {
      entries.push({ name: dirent.name, fullPath, kind: "file" });
    }
  }

  return entries.sort(compareEntries);
}

function compareEntries(left: DirectoryEntry, right: DirectoryEntry): number {
  const leftReadme = isReadme(left.name);
  const rightReadme = isReadme(right.name);
  if (leftReadme !== rightReadme) {
    return leftReadme ? -1 : 1;
  }

  if (left.kind !== right.kind) {
    return left.kind === "directory" ? -1 : 1;
  }

  const numeric = compareNumericPrefix(left.name, right.name);
  if (numeric !== 0) {
    return numeric;
  }

  return left.name.localeCompare(right.name, "zh-Hant", {
    numeric: true,
    sensitivity: "base"
  });
}

function compareNumericPrefix(left: string, right: string): number {
  const leftParts = numericPrefix(left);
  const rightParts = numericPrefix(right);
  if (!leftParts.length || !rightParts.length) {
    return 0;
  }

  const maxLength = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < maxLength; index += 1) {
    const leftValue = leftParts[index] ?? 0;
    const rightValue = rightParts[index] ?? 0;
    if (leftValue !== rightValue) {
      return leftValue - rightValue;
    }
  }

  return 0;
}

function numericPrefix(value: string): number[] {
  const match = value.match(/^(\d+(?:[._]\d+)*)/);
  if (!match) {
    return [];
  }
  return match[1].split(/[._]/).map((part) => Number(part));
}

function resolveMarkdownPath(input: unknown): { relativePath: string; fullPath: string } {
  const relativePath = normalizeRelativePath(input);
  if (path.posix.extname(relativePath).toLowerCase() !== ".md") {
    throw new HttpError(400, "Only Markdown files can be read or written.");
  }

  const fullPath = path.resolve(knowledgeRoot, ...relativePath.split("/"));
  assertInside(knowledgeRoot, fullPath, "Path escapes the knowledge base root.");
  return { relativePath, fullPath };
}

async function ensureReadableFile(fullPath: string): Promise<void> {
  const stat = await fs.stat(fullPath).catch((error: unknown) => {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new HttpError(404, "Markdown document not found.");
    }
    throw error;
  });

  if (!stat.isFile()) {
    throw new HttpError(400, "Path is not a readable Markdown file.");
  }
}

function normalizeRelativePath(input: unknown): string {
  if (typeof input !== "string") {
    throw new HttpError(400, "Path must be a string.");
  }

  const raw = input.trim().replace(/\\/g, "/");
  if (!raw || raw.includes("\0") || path.posix.isAbsolute(raw)) {
    throw new HttpError(400, "Invalid path.");
  }

  const normalized = path.posix.normalize(raw);
  if (normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    throw new HttpError(400, "Path traversal is not allowed.");
  }

  const rootSegment = normalized.split("/")[0];
  if (reservedRootNames.has(rootSegment)) {
    throw new HttpError(400, "Reader and notes folders are not readable documents.");
  }

  return normalized;
}

function assertInside(root: string, target: string, message: string): void {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const rootForCompare = process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot;
  const targetForCompare =
    process.platform === "win32" ? resolvedTarget.toLowerCase() : resolvedTarget;
  const rootWithSeparator = rootForCompare.endsWith(path.sep)
    ? rootForCompare
    : `${rootForCompare}${path.sep}`;

  if (targetForCompare !== rootForCompare && !targetForCompare.startsWith(rootWithSeparator)) {
    throw new HttpError(400, message);
  }
}

function notePathForDoc(relativeDocPath: string): { relativePath: string; fullPath: string } {
  const parsed = path.posix.parse(relativeDocPath);
  const relativePath = path.posix.join(parsed.dir, `${parsed.name}.json`);
  const fullPath = path.resolve(notesRoot, ...relativePath.split("/"));
  assertInside(notesRoot, fullPath, "Note path escapes the notes root.");
  return { relativePath, fullPath };
}

async function readNoteForDoc(relativeDocPath: string): Promise<NoteData> {
  const notePath = notePathForDoc(relativeDocPath);
  try {
    const raw = await fs.readFile(notePath.fullPath, "utf8");
    return normalizeNote(JSON.parse(raw));
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return emptyNote();
    }
    throw error;
  }
}

function normalizeNote(input: unknown): NoteData {
  const value = isRecord(input) ? input : {};
  const rawTodos = Array.isArray(value.todos) ? value.todos : [];
  const todos = rawTodos
    .filter(isRecord)
    .slice(0, 200)
    .map((todo, index) => ({
      id: typeof todo.id === "string" && todo.id.trim() ? todo.id : `todo-${Date.now()}-${index}`,
      text: typeof todo.text === "string" ? todo.text.slice(0, 1000) : "",
      done: Boolean(todo.done)
    }))
    .filter((todo) => todo.text.trim());

  const tags = (Array.isArray(value.tags) ? value.tags : [])
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 20);

  const status = allowedStatuses.has(value.status as NoteStatus)
    ? (value.status as NoteStatus)
    : "unread";

  return {
    noteMarkdown: typeof value.noteMarkdown === "string" ? value.noteMarkdown : "",
    todos,
    tags: Array.from(new Set(tags)),
    status,
    updatedAt: new Date().toISOString()
  };
}

function emptyNote(): NoteData {
  return {
    noteMarkdown: "",
    todos: [],
    tags: [],
    status: "unread",
    updatedAt: null
  };
}

async function writeRevision(relativeDocPath: string, content: string): Promise<string> {
  const parsed = path.posix.parse(relativeDocPath);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const relativeRevisionPath = path.posix.join(
    parsed.dir,
    `${parsed.name}.${stamp}${parsed.ext}`
  );
  const fullRevisionPath = path.resolve(revisionsRoot, ...relativeRevisionPath.split("/"));
  assertInside(revisionsRoot, fullRevisionPath, "Revision path escapes the revisions root.");
  await fs.mkdir(path.dirname(fullRevisionPath), { recursive: true });
  await fs.writeFile(fullRevisionPath, content, "utf8");
  return toPosixPath(path.relative(notesRoot, fullRevisionPath));
}

function countDocuments(nodes: TreeNode[]): number {
  return nodes.reduce((count, node) => {
    if (node.type === "doc") {
      return count + 1;
    }
    return count + countDocuments(node.children ?? []);
  }, 0);
}

function firstHeading(content: string): string | null {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : null;
}

function titleFromFileName(relativePath: string): string {
  const baseName = path.posix.basename(relativePath, ".md");
  return baseName.replace(/_/g, " ");
}

function isReadme(name: string): boolean {
  return name.toLowerCase() === "readme.md";
}

function toPosixPath(value: string): string {
  return value.split(path.sep).join("/");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
