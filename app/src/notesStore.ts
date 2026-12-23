export type Note = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  linkedTaskId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
};

export type NotesSyncMode = "local" | "gdrive";

export type NotesSyncConfig = {
  mode: NotesSyncMode;
  gdriveClientId: string;
  gdriveAccessToken: string | null;
  gdriveFileId: string | null;
  lastSyncedAt: string | null;
};

const NOTES_KEY = "breather_notes_v1";
const SYNC_KEY = "breather_notes_sync_v1";
const GDRIVE_FILE_NAME = "breather-notes-sync.json";

export const DEFAULT_SYNC_CONFIG: NotesSyncConfig = {
  mode: "local",
  gdriveClientId: "",
  gdriveAccessToken: null,
  gdriveFileId: null,
  lastSyncedAt: null,
};

export function loadNotes(): Note[] {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveNotes(notes: Note[]): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    // Storage quota or restricted environment
  }
}

export function loadSyncConfig(): NotesSyncConfig {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    if (!raw) return { ...DEFAULT_SYNC_CONFIG };
    return { ...DEFAULT_SYNC_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SYNC_CONFIG };
  }
}

export function saveSyncConfig(cfg: NotesSyncConfig): void {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore
  }
}

export function createNote(linkedTaskId: string | null = null): Note {
  const now = new Date().toISOString();
  return {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: "",
    content: "",
    tags: [],
    pinned: false,
    linkedTaskId,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

/** Soft-delete a note so Google Drive sync propagates the delete instead of resurrecting it. */
export function markNoteDeleted(notes: Note[], id: string): Note[] {
  const now = new Date().toISOString();
  return notes.map((n) =>
    n.id === id ? { ...n, deletedAt: now, updatedAt: now } : n
  );
}

/** Merge local and remote notes by newest `updatedAt` per note ID (preserving delete tombstones). */
export function mergeNotes(local: Note[], remote: Note[]): Note[] {
  const map = new Map<string, Note>();
  for (const n of remote) map.set(n.id, n);
  for (const n of local) {
    const existing = map.get(n.id);
    if (!existing || new Date(n.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
      map.set(n.id, n);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

/** Sanitize rich-note HTML before rendering into contentEditable (blocks XSS/script injection). */
const ALLOWED_TAGS = new Set([
  "DIV", "P", "BR", "SPAN", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL",
  "H1", "H2", "H3", "UL", "OL", "LI", "BLOCKQUOTE", "FONT", "INPUT",
]);

export function sanitizeNoteHtml(html: string): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (!ALLOWED_TAGS.has(el.tagName)) {
          if (el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "IFRAME") {
            el.remove();
          } else {
            // Unwrap disallowed tags while keeping safe text
            const frag = doc.createDocumentFragment();
            while (el.firstChild) frag.appendChild(el.firstChild);
            el.replaceWith(frag);
            walk(node);
          }
          continue;
        }
        // Strip all event handlers and unsafe attributes
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith("on") || name === "style" || name === "href" || name === "src") {
            el.removeAttribute(attr.name);
            continue;
          }
          if (el.tagName === "INPUT") {
            if (name !== "type" && name !== "checked") el.removeAttribute(attr.name);
          } else if (name !== "class" && name !== "contenteditable" && name !== "size") {
            el.removeAttribute(attr.name);
          }
        }
        if (el.tagName === "INPUT" && el.getAttribute("type") !== "checkbox") {
          el.remove();
          continue;
        }
        walk(el);
      }
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

/** Build a Google OAuth2 URL using a loopback redirect safe for desktop/mobile system browsers. */
export function buildGoogleAuthUrl(clientId: string): string {
  const params = new URLSearchParams({
    client_id: clientId.trim(),
    redirect_uri: "http://127.0.0.1",
    response_type: "token",
    scope: "https://www.googleapis.com/auth/drive.appdata",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export type SyncResult = {
  ok: boolean;
  notes?: Note[];
  config?: NotesSyncConfig;
  message: string;
};

/**
 * Sync local notes with Google Drive (stored in the private appDataFolder).
 * Downloads remote notes, merges by updatedAt (with delete tombstones), and uploads.
 */
export async function syncWithGoogleDrive(
  localNotes: Note[],
  config: NotesSyncConfig
): Promise<SyncResult> {
  if (config.mode !== "gdrive") {
    return { ok: true, notes: localNotes, config, message: "Saved locally" };
  }
  const token = config.gdriveAccessToken;
  if (!token) {
    return {
      ok: false,
      message: "Connect your Google account in Settings to sync with Google Drive.",
    };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  try {
    let fileId = config.gdriveFileId;
    if (!fileId) {
      const listRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name='${GDRIVE_FILE_NAME}'&fields=files(id,name,modifiedTime)`,
        { headers }
      );
      if (listRes.status === 401) {
        const nextCfg = { ...config, gdriveAccessToken: null };
        saveSyncConfig(nextCfg);
        return { ok: false, config: nextCfg, message: "Google Drive session expired. Please reconnect." };
      }
      if (!listRes.ok) {
        return { ok: false, message: `Google Drive error (${listRes.status}).` };
      }
      const listData = await listRes.json();
      fileId = listData.files?.[0]?.id ?? null;
    }

    let remoteNotes: Note[] = [];
    if (fileId) {
      const dlRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
        { headers }
      );
      if (dlRes.ok) {
        const parsed = await dlRes.json();
        if (Array.isArray(parsed?.notes)) {
          remoteNotes = parsed.notes;
        }
      } else if (dlRes.status === 404) {
        fileId = null;
      }
    }

    const merged = mergeNotes(localNotes, remoteNotes);
    const payload = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), notes: merged });

    if (fileId) {
      const upRes = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
        {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "application/json" },
          body: payload,
        }
      );
      if (!upRes.ok) {
        return { ok: false, message: `Failed to upload notes (${upRes.status}).` };
      }
    } else {
      const boundary = "breather_notes_boundary";
      const metadata = JSON.stringify({
        name: GDRIVE_FILE_NAME,
        parents: ["appDataFolder"],
      });
      const multipart =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n` +
        `--${boundary}--`;
      const createRes = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id`,
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": `multipart/related; boundary=${boundary}`,
          },
          body: multipart,
        }
      );
      if (!createRes.ok) {
        return { ok: false, message: `Failed to create Drive sync file (${createRes.status}).` };
      }
      const created = await createRes.json();
      fileId = created.id ?? null;
    }

    const nextCfg: NotesSyncConfig = {
      ...config,
      gdriveFileId: fileId,
      lastSyncedAt: new Date().toISOString(),
    };
    saveNotes(merged);
    saveSyncConfig(nextCfg);

    return {
      ok: true,
      notes: merged,
      config: nextCfg,
      message: "Synced with Google Drive",
    };
  } catch {
    return {
      ok: false,
      message: "Offline — notes saved locally. Will sync when back online.",
    };
  }
}

/** Export a single note as a clean downloadable .md file. */
export function exportNoteAsMarkdown(note: Note): void {
  const title = note.title.trim() || "Untitled Note";
  const doc = new DOMParser().parseFromString(note.content || "", "text/html");
  const lines: string[] = [];
  doc.body.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent?.trim();
      if (t) lines.push(t);
      return;
    }
    const el = node as HTMLElement;
    if (el.classList?.contains("rich-todo")) {
      const cb = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const txt = el.querySelector(".rich-todo__text")?.textContent?.trim() ?? "";
      lines.push(`- [${cb?.checked ? "x" : " "}] ${txt}`);
    } else if (el.tagName === "H1") {
      lines.push(`# ${el.textContent?.trim() ?? ""}`);
    } else if (el.tagName === "H2") {
      lines.push(`## ${el.textContent?.trim() ?? ""}`);
    } else if (el.tagName === "H3") {
      lines.push(`### ${el.textContent?.trim() ?? ""}`);
    } else if (el.tagName === "UL") {
      el.querySelectorAll("li").forEach((li) => lines.push(`- ${li.textContent?.trim() ?? ""}`));
    } else if (el.tagName === "OL") {
      el.querySelectorAll("li").forEach((li, i) => lines.push(`${i + 1}. ${li.textContent?.trim() ?? ""}`));
    } else if (el.tagName === "BLOCKQUOTE") {
      lines.push(`> ${el.textContent?.trim() ?? ""}`);
    } else {
      lines.push(el.textContent?.trim() ?? "");
    }
  });

  const frontmatter = [
    "---",
    `title: "${title.replace(/"/g, '\\"')}"`,
    `tags: [${note.tags.join(", ")}]`,
    `updated: ${note.updatedAt}`,
    "---",
    "",
  ].join("\n");
  const blob = new Blob([frontmatter + lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "note"}.md`;
  a.click();
  URL.revokeObjectURL(url);
}
