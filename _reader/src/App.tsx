import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Edit3,
  FileText,
  Folder,
  FolderOpen,
  ListChecks,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sun,
  Trash2,
  X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { fetchDoc, fetchTree, saveDoc, saveNote } from "./api";
import { compactPath, extractHeadings, noteComparable, titleFromFileName } from "./markdown";
import type { HeadingItem } from "./markdown";
import type { DocResponse, NoteData, NoteStatus, TodoItem, TreeNode } from "./types";

const statusLabels: Record<NoteStatus, string> = {
  unread: "未讀",
  reading: "閱讀中",
  done: "已完成",
  review: "待複習"
};

const emptyNote: NoteData = {
  noteMarkdown: "",
  todos: [],
  tags: [],
  status: "unread",
  updatedAt: null
};

export default function App() {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [documentsCount, setDocumentsCount] = useState(0);
  const [selectedPath, setSelectedPath] = useState(() => localStorage.getItem("kb:selectedPath") ?? "");
  const [doc, setDoc] = useState<DocResponse | null>(null);
  const [content, setContent] = useState("");
  const [originalContent, setOriginalContent] = useState("");
  const [note, setNote] = useState<NoteData>(emptyNote);
  const [originalNote, setOriginalNote] = useState<NoteData>(emptyNote);
  const [isEditing, setIsEditing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [loadingTree, setLoadingTree] = useState(true);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [savingDocument, setSavingDocument] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [newTodo, setNewTodo] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("kb:sidebarCollapsed") === "true"
  );
  const [inspectorCollapsed, setInspectorCollapsed] = useState(
    () => localStorage.getItem("kb:inspectorCollapsed") === "true"
  );
  const [darkMode, setDarkMode] = useState(() => {
    const storedTheme = localStorage.getItem("kb:theme");
    if (storedTheme) {
      return storedTheme === "dark";
    }
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  const docDirty = content !== originalContent;
  const noteDirty = noteComparable(note) !== noteComparable(originalNote);
  const headings = useMemo(() => extractHeadings(content), [content]);
  const filteredTree = useMemo(() => filterTree(tree, searchTerm), [tree, searchTerm]);
  const shellClassName = [
    "app-shell",
    sidebarCollapsed ? "sidebar-collapsed" : "",
    inspectorCollapsed ? "inspector-collapsed" : ""
  ]
    .filter(Boolean)
    .join(" ");

  const refreshTree = useCallback(async () => {
    setLoadingTree(true);
    const result = await fetchTree();
    setTree(result.tree);
    setDocumentsCount(result.documentsCount);
    setLoadingTree(false);

    if (!selectedPath) {
      const first = firstDocumentPath(result.tree);
      if (first) {
        setSelectedPath(first);
        localStorage.setItem("kb:selectedPath", first);
      }
    }
  }, [selectedPath]);

  useEffect(() => {
    refreshTree().catch((caughtError: unknown) => {
      setError(errorMessage(caughtError));
      setLoadingTree(false);
    });
  }, [refreshTree]);

  useEffect(() => {
    if (!selectedPath) {
      return;
    }

    let active = true;
    setLoadingDoc(true);
    setError("");

    fetchDoc(selectedPath)
      .then((result) => {
        if (!active) {
          return;
        }
        setDoc(result);
        setContent(result.content);
        setOriginalContent(result.content);
        setNote(result.note);
        setOriginalNote(result.note);
        setIsEditing(false);
        setLoadingDoc(false);
      })
      .catch((caughtError: unknown) => {
        if (!active) {
          return;
        }
        setError(errorMessage(caughtError));
        setLoadingDoc(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPath]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!docDirty && !noteDirty) {
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [docDirty, noteDirty]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    localStorage.setItem("kb:theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem("kb:sidebarCollapsed", String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    localStorage.setItem("kb:inspectorCollapsed", String(inspectorCollapsed));
  }, [inspectorCollapsed]);

  const selectDocument = (path: string) => {
    if (path === selectedPath) {
      return;
    }

    if (docDirty && !window.confirm("目前 Markdown 尚未儲存，確定切換文章？")) {
      return;
    }
    if (noteDirty && !window.confirm("目前筆記尚未儲存，確定切換文章？")) {
      return;
    }

    setSelectedPath(path);
    localStorage.setItem("kb:selectedPath", path);
    setMessage("");
  };

  const handleSaveDocument = async () => {
    if (!doc) {
      return;
    }

    setSavingDocument(true);
    setError("");
    try {
      const result = await saveDoc(doc.path, content);
      setOriginalContent(content);
      setIsEditing(false);
      setMessage(result.revisionPath ? `已儲存，備份：${result.revisionPath}` : "已儲存");
    } catch (caughtError) {
      setError(errorMessage(caughtError));
    } finally {
      setSavingDocument(false);
    }
  };

  const handleCancelEdit = () => {
    if (docDirty && !window.confirm("放棄目前 Markdown 修改？")) {
      return;
    }
    setContent(originalContent);
    setIsEditing(false);
  };

  const handleSaveNote = async () => {
    if (!doc) {
      return;
    }

    setSavingNote(true);
    setError("");
    try {
      const result = await saveNote(doc.path, note);
      setNote(result.note);
      setOriginalNote(result.note);
      setMessage("筆記已儲存");
      await refreshTree();
    } catch (caughtError) {
      setError(errorMessage(caughtError));
    } finally {
      setSavingNote(false);
    }
  };

  const updateTodo = (id: string, patch: Partial<TodoItem>) => {
    setNote((current) => ({
      ...current,
      todos: current.todos.map((todo) => (todo.id === id ? { ...todo, ...patch } : todo))
    }));
  };

  const addTodo = () => {
    const text = newTodo.trim();
    if (!text) {
      return;
    }

    const id = crypto.randomUUID ? crypto.randomUUID() : `todo-${Date.now()}`;
    setNote((current) => ({
      ...current,
      todos: [...current.todos, { id, text, done: false }]
    }));
    setNewTodo("");
  };

  const deleteTodo = (id: string) => {
    setNote((current) => ({
      ...current,
      todos: current.todos.filter((todo) => todo.id !== id)
    }));
  };

  return (
    <div className={shellClassName}>
      <aside className="sidebar" aria-label="章節樹">
        <div className="sidebar-header">
          <div className="sidebar-title">
            {!sidebarCollapsed ? (
              <>
                <p className="eyebrow">Knowledge Base</p>
                <h1>閱讀器</h1>
              </>
            ) : (
              <BookOpen size={20} aria-hidden="true" />
            )}
          </div>
          <div className="header-actions">
            {!sidebarCollapsed && (
              <button className="icon-button" onClick={() => refreshTree()} aria-label="重新整理">
                <RefreshCw size={18} />
              </button>
            )}
            <button
              className="icon-button"
              onClick={() => setSidebarCollapsed((current) => !current)}
              aria-label={sidebarCollapsed ? "展開左側資料夾" : "收合左側資料夾"}
              title={sidebarCollapsed ? "展開左側資料夾" : "收合左側資料夾"}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
          </div>
        </div>

        {!sidebarCollapsed ? (
          <>
            <label className="search-box">
              <Search size={18} />
              <input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="搜尋文章"
              />
            </label>

            <div className="tree-meta">{documentsCount} 篇 Markdown</div>

            <div className="tree-scroll">
              {loadingTree ? (
                <div className="muted-row">載入中</div>
              ) : (
                <TreeList
                  nodes={filteredTree}
                  collapsed={collapsed}
                  selectedPath={selectedPath}
                  onToggle={(id) =>
                    setCollapsed((current) => {
                      const next = new Set(current);
                      if (next.has(id)) {
                        next.delete(id);
                      } else {
                        next.add(id);
                      }
                      return next;
                    })
                  }
                  onSelect={selectDocument}
                />
              )}
            </div>
          </>
        ) : (
          <div className="rail-label" aria-hidden="true">
            章節
          </div>
        )}
      </aside>

      <main className="reader">
        <header className="reader-header">
          <div className="reader-title-block">
            <p className="doc-path">{doc ? compactPath(doc.path) : "未選取文章"}</p>
            <h2>{doc?.title ?? "選取文章開始閱讀"}</h2>
          </div>
          <div className="reader-actions">
            <button
              className="icon-button"
              onClick={() => setDarkMode((current) => !current)}
              aria-label={darkMode ? "切換淺色模式" : "切換深色模式"}
              title={darkMode ? "切換淺色模式" : "切換深色模式"}
            >
              {darkMode ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            {isEditing ? (
              <>
                <button className="ghost-button" onClick={handleCancelEdit}>
                  <X size={17} />
                  取消
                </button>
                <button
                  className="primary-button"
                  onClick={handleSaveDocument}
                  disabled={!docDirty || savingDocument}
                >
                  <Save size={17} />
                  {savingDocument ? "儲存中" : "儲存"}
                </button>
              </>
            ) : (
              <button className="primary-button" onClick={() => setIsEditing(true)} disabled={!doc}>
                <Edit3 size={17} />
                編輯
              </button>
            )}
          </div>
        </header>

        {(message || error || docDirty) && (
          <div className={`notice ${error ? "notice-error" : ""}`}>
            {error || (docDirty ? "Markdown 尚未儲存" : message)}
          </div>
        )}

        <section className="document-surface" aria-live="polite">
          {loadingDoc ? (
            <div className="empty-state">載入文章中</div>
          ) : isEditing ? (
            <textarea
              className="markdown-editor"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              spellCheck={false}
            />
          ) : doc ? (
            <MarkdownPreview content={content} headings={headings} />
          ) : (
            <div className="empty-state">左側選取文章</div>
          )}
        </section>
      </main>

      <aside className="inspector" aria-label="文章資訊">
        <div className="inspector-header">
          {!inspectorCollapsed && (
            <div className="panel-title">
              <Edit3 size={18} />
              <h3>筆記與註記</h3>
              {noteDirty && <span className="dirty-dot" aria-label="筆記尚未儲存" />}
            </div>
          )}
          <button
            className="icon-button"
            onClick={() => setInspectorCollapsed((current) => !current)}
            aria-label={inspectorCollapsed ? "展開右側筆記" : "收合右側筆記"}
            title={inspectorCollapsed ? "展開右側筆記" : "收合右側筆記"}
          >
            {inspectorCollapsed ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}
          </button>
        </div>

        {!inspectorCollapsed ? (
          <>
            <section className="panel-section">
              <div className="panel-title">
                <BookOpen size={18} />
                <h3>本文目錄</h3>
              </div>
              <nav className="outline">
                {headings.length ? (
                  headings.map((heading) => (
                    <a
                      key={heading.id}
                      href={`#${heading.id}`}
                      style={{ paddingLeft: `${Math.max(0, heading.level - 1) * 12}px` }}
                    >
                      {heading.text}
                    </a>
                  ))
                ) : (
                  <span className="muted-row">無標題</span>
                )}
              </nav>
            </section>

            <section className="panel-section">
              <div className="panel-title">
                <ListChecks size={18} />
                <h3>閱讀狀態</h3>
              </div>
              <select
                className="status-select"
                value={note.status}
                onChange={(event) =>
                  setNote((current) => ({ ...current, status: event.target.value as NoteStatus }))
                }
                disabled={!doc}
              >
                {(Object.keys(statusLabels) as NoteStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </select>
            </section>

            <section className="panel-section">
              <div className="panel-title">
                <Edit3 size={18} />
                <h3>篇章筆記</h3>
              </div>
              <textarea
                className="note-editor"
                value={note.noteMarkdown}
                onChange={(event) =>
                  setNote((current) => ({ ...current, noteMarkdown: event.target.value }))
                }
                disabled={!doc}
                placeholder="筆記"
              />
              <input
                className="tag-input"
                value={note.tags.join(", ")}
                onChange={(event) =>
                  setNote((current) => ({
                    ...current,
                    tags: event.target.value
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean)
                  }))
                }
                disabled={!doc}
                placeholder="標籤，以逗號分隔"
              />
            </section>

            <section className="panel-section">
              <div className="panel-title">
                <Check size={18} />
                <h3>待辦</h3>
              </div>
              <div className="todo-list">
                {note.todos.map((todo) => (
                  <div className="todo-item" key={todo.id}>
                    <input
                      type="checkbox"
                      checked={todo.done}
                      onChange={(event) => updateTodo(todo.id, { done: event.target.checked })}
                    />
                    <input
                      value={todo.text}
                      onChange={(event) => updateTodo(todo.id, { text: event.target.value })}
                    />
                    <button className="icon-button subtle" onClick={() => deleteTodo(todo.id)} aria-label="刪除待辦">
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="todo-add">
                <input
                  value={newTodo}
                  onChange={(event) => setNewTodo(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      addTodo();
                    }
                  }}
                  disabled={!doc}
                  placeholder="新增待辦"
                />
                <button className="icon-button" onClick={addTodo} disabled={!doc} aria-label="新增待辦">
                  <Plus size={18} />
                </button>
              </div>
            </section>

            <button
              className="primary-button save-note"
              onClick={handleSaveNote}
              disabled={!doc || !noteDirty || savingNote}
            >
              <Save size={17} />
              {savingNote ? "儲存中" : noteDirty ? "儲存筆記" : "筆記已同步"}
            </button>
          </>
        ) : (
          <div className="rail-label" aria-hidden="true">
            筆記
          </div>
        )}
      </aside>
    </div>
  );
}

function MarkdownPreview({ content, headings }: { content: string; headings: HeadingItem[] }) {
  let headingIndex = 0;

  const headingRenderer =
    (level: number) =>
    ({ children }: { children?: React.ReactNode }) => {
      const heading = headings[headingIndex] ?? {
        id: `heading-${headingIndex + 1}`,
        level,
        text: ""
      };
      headingIndex += 1;
      const Tag = `h${level}` as keyof JSX.IntrinsicElements;
      return (
        <Tag id={heading.id} className="doc-heading">
          {children}
        </Tag>
      );
    };

  return (
    <article className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: headingRenderer(1),
          h2: headingRenderer(2),
          h3: headingRenderer(3),
          h4: headingRenderer(4),
          a: ({ children, href }) => (
            <a href={href} target={href?.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
              {children}
            </a>
          )
        }}
      >
        {content}
      </ReactMarkdown>
    </article>
  );
}

function TreeList({
  nodes,
  collapsed,
  selectedPath,
  onToggle,
  onSelect,
  depth = 0
}: {
  nodes: TreeNode[];
  collapsed: Set<string>;
  selectedPath: string;
  onToggle: (id: string) => void;
  onSelect: (path: string) => void;
  depth?: number;
}) {
  return (
    <div className="tree-list">
      {nodes.map((node) =>
        node.type === "doc" ? (
          <button
            className={`tree-row doc-row ${selectedPath === node.path ? "active" : ""}`}
            key={node.id}
            style={{ paddingLeft: `${12 + depth * 16}px` }}
            onClick={() => onSelect(node.path)}
          >
            <FileText size={16} />
            <span>{titleFromFileName(node.name)}</span>
            <StatusDot status={node.status ?? "unread"} hasNote={Boolean(node.hasNote)} />
          </button>
        ) : (
          <div key={node.id}>
            <button
              className="tree-row folder-row"
              style={{ paddingLeft: `${8 + depth * 16}px` }}
              onClick={() => onToggle(node.id)}
            >
              {collapsed.has(node.id) ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
              {collapsed.has(node.id) ? <Folder size={16} /> : <FolderOpen size={16} />}
              <span>{node.name}</span>
            </button>
            {!collapsed.has(node.id) && node.children?.length ? (
              <TreeList
                nodes={node.children}
                collapsed={collapsed}
                selectedPath={selectedPath}
                onToggle={onToggle}
                onSelect={onSelect}
                depth={depth + 1}
              />
            ) : null}
          </div>
        )
      )}
    </div>
  );
}

function StatusDot({ status, hasNote }: { status: NoteStatus; hasNote: boolean }) {
  return (
    <span className={`status-dot ${status}`} title={`${statusLabels[status]}${hasNote ? " / 有筆記" : ""}`}>
      {hasNote ? <Circle size={10} fill="currentColor" /> : <Circle size={10} />}
    </span>
  );
}

function filterTree(nodes: TreeNode[], searchTerm: string): TreeNode[] {
  const query = searchTerm.trim().toLowerCase();
  if (!query) {
    return nodes;
  }

  return nodes.flatMap((node) => {
    const selfMatches = `${node.name} ${node.path}`.toLowerCase().includes(query);
    if (node.type === "doc") {
      return selfMatches ? [node] : [];
    }

    const children = filterTree(node.children ?? [], query);
    if (selfMatches || children.length) {
      return [{ ...node, children }];
    }
    return [];
  });
}

function firstDocumentPath(nodes: TreeNode[]): string | null {
  for (const node of nodes) {
    if (node.type === "doc") {
      return node.path;
    }
    const child = firstDocumentPath(node.children ?? []);
    if (child) {
      return child;
    }
  }
  return null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "發生未預期錯誤";
}
