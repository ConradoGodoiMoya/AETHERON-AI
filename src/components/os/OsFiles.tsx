"use client";

import { useMemo, useState } from "react";
import { Check, ChevronRight, Copy, FileCode2, FolderTree, Loader2 } from "lucide-react";
import { Panel } from "@/components/ui/Panel";
import { buildTree, type FileTreeNode } from "@/lib/os/files";
import { useOs } from "@/lib/store/os";
import { cn } from "@/lib/utils";

function TreeNode({ node, depth }: { node: FileTreeNode; depth: number }) {
  const selected = useOs((s) => s.selectedPath);
  const writing = useOs((s) => s.writingPath);
  const select = useOs((s) => s.select);
  const [open, setOpen] = useState(true);

  if (node.children) {
    return (
      <li>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-zinc-400 hover:text-zinc-200"
          style={{ paddingLeft: depth * 12 + 4 }}
        >
          <ChevronRight className={cn("h-3 w-3 transition-transform", open && "rotate-90")} />
          {node.name}
        </button>
        {open && (
          <ul>
            {node.children.map((c) => (
              <TreeNode key={c.path} node={c} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <li>
      <button
        type="button"
        onClick={() => select(node.path)}
        className={cn(
          "flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left",
          selected === node.path ? "bg-aether-500/15 text-zinc-100" : "text-zinc-400 hover:text-zinc-200",
        )}
        style={{ paddingLeft: depth * 12 + 18 }}
      >
        <FileCode2 className="h-3 w-3 shrink-0 text-aether-400/80" />
        <span className="truncate">{node.name}</span>
        {writing === node.path && <Loader2 className="ml-auto h-3 w-3 animate-spin text-sky-300" />}
      </button>
    </li>
  );
}

export function OsFiles() {
  const files = useOs((s) => s.files);
  const selectedPath = useOs((s) => s.selectedPath);
  const writingPath = useOs((s) => s.writingPath);
  const workspace = useOs((s) => s.workspace);
  const [copied, setCopied] = useState(false);

  const paths = Object.keys(files);
  // Show a file the model is about to write even before its content lands.
  const tree = useMemo(() => {
    const all = Object.keys(files);
    return buildTree(writingPath && !files[writingPath] ? [...all, writingPath] : all);
  }, [files, writingPath]);
  const file = selectedPath ? files[selectedPath] : undefined;
  const lines = file?.content.split("\n") ?? [];

  async function copy() {
    if (!file) return;
    await navigator.clipboard.writeText(file.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Panel
      title="Arquivos gerados"
      icon={FolderTree}
      className="min-h-[480px] lg:h-full lg:min-h-0"
      actions={<span className="font-mono text-[10px] text-zinc-500">{paths.length} arquivos</span>}
    >
      {paths.length === 0 && !writingPath ? (
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-zinc-600">
          {workspace === "hardware"
            ? "Os arquivos de fabricação aparecem aqui: modelo CAD (.cad.json, .scad, .dxf) e o firmware ESP32 (PlatformIO)."
            : "A estrutura do projeto aparece aqui enquanto a IA escreve: migrações SQL, rotas de API, autenticação e telas."}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <ul className="scroll-thin max-h-[38%] shrink-0 overflow-y-auto border-b border-rim/70 p-2 font-mono text-[11px]">
            {tree.map((n) => (
              <TreeNode key={n.path} node={n} depth={0} />
            ))}
          </ul>
          {file ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11px] text-zinc-500">
                <span className="truncate text-zinc-300">{file.path}</span>
                <span className="flex items-center gap-2">
                  <span>{file.language} · {lines.length} linhas</span>
                  <button type="button" className="text-zinc-500 hover:text-zinc-200" onClick={() => void copy()} aria-label="Copiar arquivo">
                    {copied ? <Check className="h-3.5 w-3.5 text-signal-ok" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </span>
              </div>
              <div className="scroll-thin min-h-0 flex-1 overflow-auto bg-void/60">
                <pre className="font-mono text-[11.5px] leading-[1.6]">
                  {lines.map((line, i) => (
                    <div key={i} className="flex hover:bg-aether-500/5">
                      <span className="w-10 shrink-0 select-none pr-3 text-right text-zinc-700">{i + 1}</span>
                      <code className="whitespace-pre pr-4 text-zinc-300">{line || " "}</code>
                    </div>
                  ))}
                </pre>
              </div>
            </div>
          ) : (
            <div className="grid flex-1 place-items-center text-xs text-zinc-600">Selecione um arquivo.</div>
          )}
        </div>
      )}
    </Panel>
  );
}
