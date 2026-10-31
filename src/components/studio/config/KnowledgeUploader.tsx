"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, HardDrive, Loader2, UploadCloud, X } from "lucide-react";
import { RAG_ACCEPT_ATTR, RAG_DEFAULT_MAX_MB, validateRagFile } from "@/lib/rag/validation";
import { useStudio } from "@/lib/store/studio";
import { cn, formatBytes } from "@/lib/utils";

export function KnowledgeUploader() {
  const knowledge = useStudio((s) => s.config.knowledge);
  const agentId = useStudio((s) => s.config.agentId);
  const upsertKnowledge = useStudio((s) => s.upsertKnowledge);
  const removeKnowledge = useStudio((s) => s.removeKnowledge);
  const pushLog = useStudio((s) => s.pushLog);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  async function upload(file: File) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const base = { id, name: file.name, size: file.size, type: file.type };

    const check = validateRagFile(file, RAG_DEFAULT_MAX_MB);
    if (!check.ok) {
      upsertKnowledge({ ...base, status: "error", error: check.reason });
      return;
    }

    upsertKnowledge({ ...base, status: "uploading" });
    const form = new FormData();
    form.append("file", file);
    form.append("agentId", agentId);

    try {
      const res = await fetch("/api/rag/upload", { method: "POST", body: form });
      const data = (await res.json()) as { status?: "indexed" | "stored-local"; chunks?: number; error?: string; note?: string };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      upsertKnowledge({ ...base, status: data.status ?? "stored-local", chunks: data.chunks });
      pushLog({ kind: "system", title: `RAG: ${file.name}`, detail: data.note ?? `${data.chunks} fragmentos indexados no pgvector.` });
    } catch (err) {
      upsertKnowledge({ ...base, status: "error", error: err instanceof Error ? err.message : "Falha no upload" });
    }
  }

  function handleFiles(files: FileList | null) {
    if (!files) return;
    Array.from(files).slice(0, 10).forEach((f) => void upload(f));
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={cn(
          "flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed px-3 py-5 text-center transition",
          dragging ? "border-aether-400 bg-aether-500/10" : "border-rim hover:border-aether-500/50",
        )}
      >
        <UploadCloud className="h-5 w-5 text-aether-400" />
        <span className="text-xs text-zinc-300">Arraste arquivos ou clique para enviar</span>
        <span className="font-mono text-[10px] text-zinc-600">
          {RAG_ACCEPT_ATTR} · máx. {RAG_DEFAULT_MAX_MB} MB
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={RAG_ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <ul className="space-y-1.5">
        {knowledge.map((k) => (
          <li key={k.id} className="flex items-center gap-2 rounded-lg border border-rim/70 bg-panel/60 px-2.5 py-2">
            <FileText className="h-4 w-4 shrink-0 text-zinc-500" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-zinc-200">{k.name}</p>
              <p className={cn("truncate font-mono text-[10px]", k.status === "error" ? "text-signal-err" : "text-zinc-500")}>
                {k.status === "error"
                  ? k.error
                  : `${formatBytes(k.size)}${k.chunks ? ` · ${k.chunks} chunks` : ""}${k.status === "stored-local" ? " · não indexado" : ""}`}
              </p>
            </div>
            {k.status === "uploading" && <Loader2 className="h-4 w-4 animate-spin text-aether-400" />}
            {k.status === "indexed" && <CheckCircle2 className="h-4 w-4 text-signal-ok" />}
            {k.status === "stored-local" && <HardDrive className="h-4 w-4 text-signal-warn" />}
            {k.status === "error" && <AlertTriangle className="h-4 w-4 text-signal-err" />}
            <button
              type="button"
              aria-label={`Remover ${k.name}`}
              onClick={() => removeKnowledge(k.id)}
              className="text-zinc-600 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
