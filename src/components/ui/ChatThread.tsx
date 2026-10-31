"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Bot, Loader2, SendHorizontal, User } from "lucide-react";
import type { ChatMessage } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

export function ChatThread({
  messages,
  pending,
  pendingLabel,
  emptyState,
  assistantName,
}: {
  messages: ChatMessage[];
  pending: boolean;
  pendingLabel: string;
  emptyState?: React.ReactNode;
  assistantName: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);

  return (
    <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
      {messages.length === 0 && emptyState}
      {messages.map((m) => (
        <motion.div
          key={m.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className={cn("flex gap-3", m.role === "user" && "flex-row-reverse")}
        >
          <span
            className={cn(
              "grid h-7 w-7 shrink-0 place-items-center rounded-lg border",
              m.role === "user" ? "border-rim bg-panel text-zinc-400" : "border-aether-500/40 bg-aether-500/10 text-aether-300",
            )}
          >
            {m.role === "user" ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
          </span>
          <div className={cn("max-w-[85%] space-y-1", m.role === "user" && "text-right")}>
            <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-600">{m.role === "user" ? "Você" : assistantName}</p>
            <div
              className={cn(
                "whitespace-pre-wrap rounded-xl px-3.5 py-2.5 text-left text-sm leading-relaxed",
                m.role === "user"
                  ? "bg-aether-500/15 text-zinc-100 ring-1 ring-aether-500/30"
                  : "bg-panel/80 text-zinc-200 ring-1 ring-rim",
              )}
            >
              {m.content}
            </div>
          </div>
        </motion.div>
      ))}
      {pending && (
        <div className="flex items-center gap-2 pl-10 font-mono text-xs text-aether-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {pendingLabel}
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

export function ChatComposer({
  onSend,
  disabled,
  placeholder,
}: {
  onSend: (text: string) => void;
  disabled: boolean;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const value = ref.current?.value.trim();
    if (!value || disabled) return;
    onSend(value);
    if (ref.current) ref.current.value = "";
  }

  return (
    <form
      className="flex items-end gap-2 border-t border-rim/70 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <textarea
        ref={ref}
        rows={1}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field scroll-thin max-h-40 min-h-[40px] flex-1 resize-none"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button type="submit" className="btn-primary h-10 w-10 p-0" disabled={disabled} aria-label="Enviar">
        <SendHorizontal className="h-4 w-4" />
      </button>
    </form>
  );
}
