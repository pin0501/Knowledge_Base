export type NoteStatus = "unread" | "reading" | "done" | "review";

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

export interface NoteData {
  noteMarkdown: string;
  todos: TodoItem[];
  tags: string[];
  status: NoteStatus;
  updatedAt: string | null;
}

export interface TreeNode {
  id: string;
  type: "topic" | "section" | "doc";
  name: string;
  path: string;
  children?: TreeNode[];
  status?: NoteStatus;
  hasNote?: boolean;
}

export interface TreeResponse {
  root: string;
  tree: TreeNode[];
  documentsCount: number;
  generatedAt: string;
}

export interface DocResponse {
  path: string;
  title: string;
  content: string;
  note: NoteData;
}

export interface SaveDocResponse {
  ok: boolean;
  path: string;
  revisionPath: string | null;
  updatedAt: string;
}

export interface SaveNoteResponse {
  ok: boolean;
  path: string;
  note: NoteData;
}
