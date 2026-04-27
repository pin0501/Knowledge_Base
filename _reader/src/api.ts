import type { DocResponse, NoteData, SaveDocResponse, SaveNoteResponse, TreeResponse } from "./types";

export async function fetchTree(): Promise<TreeResponse> {
  return requestJson<TreeResponse>("/api/tree");
}

export async function fetchDoc(path: string): Promise<DocResponse> {
  return requestJson<DocResponse>(`/api/doc?path=${encodeURIComponent(path)}`);
}

export async function saveDoc(path: string, content: string): Promise<SaveDocResponse> {
  return requestJson<SaveDocResponse>("/api/doc", {
    method: "PUT",
    body: JSON.stringify({ path, content })
  });
}

export async function saveNote(path: string, note: NoteData): Promise<SaveNoteResponse> {
  return requestJson<SaveNoteResponse>("/api/note", {
    method: "PUT",
    body: JSON.stringify({ path, note })
  });
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers
    }
  });

  if (!response.ok) {
    const message = await response
      .json()
      .then((body) => body.error)
      .catch(() => response.statusText);
    throw new Error(message || response.statusText);
  }

  return response.json() as Promise<T>;
}
