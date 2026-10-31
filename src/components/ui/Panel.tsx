import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function Panel({
  title,
  icon: Icon,
  actions,
  className,
  children,
}: {
  title: string;
  icon: LucideIcon;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("glass flex min-h-0 flex-col overflow-hidden", className)}>
      <header className="flex items-center justify-between gap-2 border-b border-rim/70 px-4 py-3">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-zinc-300">
          <Icon className="h-4 w-4 text-aether-400" strokeWidth={1.75} />
          {title}
        </h2>
        {actions}
      </header>
      {children}
    </section>
  );
}
