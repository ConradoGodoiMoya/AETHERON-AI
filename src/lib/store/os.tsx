"use client";

import { createContext, useContext, useState } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import type { CoreStatus } from "@/lib/agent/types";
import type { OsAuditItem, OsBlueprint, OsChatMessage, OsDevice, OsFile } from "@/lib/os/types";
import { PREVIEW_ENTRY } from "@/lib/os/types";
import type { AuthState } from "./studio";

const uid = () => Math.random().toString(36).slice(2, 10);

export interface PreviewIssue {
  id: string;
  level: "error" | "warn";
  message: string;
  ts: number;
}

export interface OsState {
  workspace: OsWorkspace;
  auth: AuthState;
  canDeploy: boolean;
  projectId: string | null;
  blueprint: OsBlueprint | null;
  files: Record<string, OsFile>;
  selectedPath: string | null;
  /** File currently being written by the model (for the live "typing" indicator). */
  writingPath: string | null;
  messages: OsChatMessage[];
  thoughts: string;
  status: CoreStatus;
  generating: boolean;
  device: OsDevice;
  /** Right-hand panel tab: web preview or the 3D hardware viewer. */
  view: "web" | "cad";
  issues: PreviewIssue[];
  /** Bumped to force the preview iframe to remount. */
  previewNonce: number;
  deployUrl: string | null;
  /** Latest architecture audit of the generated project. */
  audit: OsAuditItem[];

  setAuth: (auth: AuthState, canDeploy: boolean) => void;
  setProjectId: (id: string | null) => void;
  setBlueprint: (b: OsBlueprint) => void;
  writeFile: (file: OsFile) => void;
  deleteFile: (path: string) => void;
  select: (path: string) => void;
  setWriting: (path: string | null) => void;
  pushMessage: (m: Omit<OsChatMessage, "id">) => string;
  appendMessage: (id: string, text: string) => void;
  patchMessage: (id: string, patch: Partial<OsChatMessage>) => void;
  appendThought: (text: string) => void;
  setStatus: (s: CoreStatus) => void;
  setGenerating: (g: boolean) => void;
  setDevice: (d: OsDevice) => void;
  setView: (v: "web" | "cad") => void;
  pushIssue: (i: Omit<PreviewIssue, "id" | "ts">) => void;
  clearIssues: () => void;
  reloadPreview: () => void;
  setDeployUrl: (url: string | null) => void;
  setAudit: (items: OsAuditItem[]) => void;
  loadProject: (p: { projectId: string; blueprint: OsBlueprint | null; files: OsFile[]; messages: OsChatMessage[] }) => void;
  reset: () => void;
}

const empty = {
  projectId: null,
  blueprint: null,
  files: {},
  selectedPath: null,
  writingPath: null,
  messages: [] as OsChatMessage[],
  thoughts: "",
  status: "idle" as CoreStatus,
  generating: false,
  issues: [] as PreviewIssue[],
  deployUrl: null,
  audit: [] as OsAuditItem[],
};

/** "saas" = Aetheron OS (web apps); "hardware" = Robótica (CAD + firmware first). */
export type OsWorkspace = "saas" | "hardware";

export type OsStore = StoreApi<OsState>;

/** One independent store per workspace page, so the SaaS and Robotics canvases never share a project. */
export const createOsStore = (workspace: OsWorkspace): OsStore =>
  createStore<OsState>()((set) => ({
  ...empty,
  workspace,
  auth: { mode: "unknown" },
  canDeploy: false,
  device: "desktop",
  view: workspace === "hardware" ? "cad" : "web",
  previewNonce: 0,

  setAuth: (auth, canDeploy) => set({ auth, canDeploy }),
  setProjectId: (projectId) => set({ projectId }),
  setBlueprint: (blueprint) => set({ blueprint }),
  writeFile: (file) =>
    set((s) => ({
      files: { ...s.files, [file.path]: file },
      // Follow the generation: show the file just written unless the user picked one.
      selectedPath: s.selectedPath ?? (file.path === PREVIEW_ENTRY ? s.selectedPath : file.path),
      previewNonce: file.path === PREVIEW_ENTRY ? s.previewNonce + 1 : s.previewNonce,
      // A freshly generated chassis is the most interesting thing to show.
      view: file.path.endsWith(".cad.json") ? "cad" : s.view,
    })),
  deleteFile: (path) =>
    set((s) => {
      const files = { ...s.files };
      delete files[path];
      return { files, selectedPath: s.selectedPath === path ? null : s.selectedPath };
    }),
  select: (selectedPath) => set({ selectedPath }),
  setWriting: (writingPath) => set({ writingPath }),
  pushMessage: (m) => {
    const id = uid();
    set((s) => ({ messages: [...s.messages, { ...m, id }] }));
    return id;
  },
  appendMessage: (id, text) => set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, content: m.content + text } : m)) })),
  patchMessage: (id, patch) => set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
  appendThought: (text) => set((s) => ({ thoughts: (s.thoughts + text).slice(-4000) })),
  setStatus: (status) => set({ status }),
  setGenerating: (generating) => set({ generating }),
  setDevice: (device) => set({ device }),
  setView: (view) => set({ view }),
  pushIssue: (issue) =>
    set((s) =>
      // De-duplicate repeated runtime errors (render loops fire the same message many times).
      s.issues.some((i) => i.message === issue.message)
        ? s
        : { issues: [...s.issues, { ...issue, id: uid(), ts: Date.now() }].slice(-30) },
    ),
  clearIssues: () => set({ issues: [] }),
  reloadPreview: () => set((s) => ({ previewNonce: s.previewNonce + 1, issues: [] })),
  setDeployUrl: (deployUrl) => set({ deployUrl }),
  setAudit: (audit) => set({ audit }),
  loadProject: ({ projectId, blueprint, files, messages }) =>
    set((s) => ({
      ...empty,
      projectId,
      blueprint,
      messages,
      files: Object.fromEntries(files.map((f) => [f.path, f])),
      selectedPath: files.find((f) => f.path === "README.md")?.path ?? files[0]?.path ?? null,
      previewNonce: s.previewNonce + 1,
    })),
  reset: () => set((s) => ({ ...empty, view: s.workspace === "hardware" ? "cad" : "web", previewNonce: s.previewNonce + 1 })),
}));

const OsStoreContext = createContext<OsStore | null>(null);

export function OsStoreProvider({ workspace, children }: { workspace: OsWorkspace; children: React.ReactNode }) {
  const [store] = useState(() => createOsStore(workspace));
  return <OsStoreContext.Provider value={store}>{children}</OsStoreContext.Provider>;
}

/** The current page's store (for getState() in event handlers and actions). */
export function useOsApi(): OsStore {
  const store = useContext(OsStoreContext);
  if (!store) throw new Error("useOs* precisa estar dentro de <OsStoreProvider>.");
  return store;
}

/** Selector hook bound to the current page's store. */
export function useOs<T>(selector: (state: OsState) => T): T {
  return useStore(useOsApi(), selector);
}
