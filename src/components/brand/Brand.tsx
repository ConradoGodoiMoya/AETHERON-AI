import Image from "next/image";
import { cn } from "@/lib/utils";

/** The official AETHERON symbol (graphic mark only), with an optional cyan/violet halo. */
export function BrandSymbol({ size = 40, glow = false, className, priority }: { size?: number; glow?: boolean; className?: string; priority?: boolean }) {
  return (
    <span className={cn("relative inline-grid shrink-0 place-items-center", className)} style={{ width: size, height: size }}>
      {glow && (
        <>
          <span className="absolute inset-[-35%] rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.35),rgba(139,92,246,0.25)_45%,transparent_70%)] blur-2xl" />
          <span className="absolute inset-[-10%] animate-[spin_18s_linear_infinite] rounded-full border border-cyan-300/20 [border-top-color:rgba(167,139,250,0.7)]" />
        </>
      )}
      <Image
        src="/brand/aetheron-symbol.png"
        alt="Símbolo AETHERON"
        width={size}
        height={size}
        priority={priority}
        className={cn("relative h-full w-full object-contain", glow && "drop-shadow-[0_0_18px_rgba(34,211,238,0.55)] drop-shadow-[0_12px_28px_rgba(139,92,246,0.55)]")}
      />
    </span>
  );
}

/** "AETHERON" wordmark: wide geometric face, with the final O crossed by an orbital ring. */
export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center font-brand uppercase tracking-[0.12em]", className)} aria-label="AETHERON">
      <span aria-hidden="true">AETHER</span>
      <span aria-hidden="true" className="relative inline-block">
        O
        <svg viewBox="0 0 100 40" className="pointer-events-none absolute left-1/2 top-1/2 h-[0.62em] w-[1.75em] -translate-x-1/2 -translate-y-1/2 -rotate-[18deg] overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="orbit" x1="0" x2="1">
              <stop offset="0" stopColor="#22D3EE" />
              <stop offset="1" stopColor="#A855F7" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="20" rx="48" ry="13" fill="none" stroke="url(#orbit)" strokeWidth="5" />
        </svg>
      </span>
      <span aria-hidden="true">N</span>
    </span>
  );
}
