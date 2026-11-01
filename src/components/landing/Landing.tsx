"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Bot, Boxes, Clock, Cpu, Infinity as InfinityIcon, LayoutTemplate, LogIn, Rocket, Sparkles, X, Check } from "lucide-react";
import { PlansGrid } from "@/components/billing/PlansGrid";
import { BrandSymbol, BrandWordmark } from "@/components/brand/Brand";

const VALUE_PROPS = [
  { icon: Clock, title: "Economia de tempo", text: "O que levava semanas fica pronto em minutos: banco, API, telas, firmware e peças 3D gerados de uma vez." },
  { icon: Sparkles, title: "Zero complexidade", text: "Você descreve em português. A engine cuida da arquitetura, da segurança e dos detalhes técnicos." },
  { icon: InfinityIcon, title: "Escala automatizada", text: "Projetos nascem com multi-tenant, RLS e deploy em 1 clique — prontos para crescer com o seu negócio." },
];

const PAINS = [
  "Semanas alternando entre dezenas de ferramentas",
  "Boilerplate, configuração e integração manual",
  "Firmware e CAD separados do software",
  "Projetos que travam antes de chegar ao cliente",
];

const GAINS = [
  "Um único ecossistema para software e hardware",
  "Arquitetura enterprise gerada e auditada automaticamente",
  "CAD 3D com fixadores reais e firmware fail-safe",
  "Do prompt ao deploy no mesmo fluxo",
];

const DIVISIONS = [
  { icon: Bot, name: "Criar IA", text: "Agentes autônomos com memória, base de conhecimento, ferramentas e raciocínio inspecionável." },
  { icon: LayoutTemplate, name: "Criar SaaS", text: "Sistemas completos em Next.js com Supabase, autenticação, RLS, validação e preview ao vivo." },
  { icon: Cpu, name: "Criar Robôs", text: "Carcaças CAD 3D para impressão, centro de massa e firmware ESP32 com parada de emergência." },
];

const fade = (delay = 0) => ({ initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, delay } });

export function Landing() {
  return (
    <div className="min-h-dvh overflow-x-hidden bg-void text-zinc-100">
      {/* Navbar */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/5 bg-void/70 backdrop-blur-xl">
        <nav className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandSymbol size={30} />
            <BrandWordmark className="text-sm text-white" />
          </Link>
          <div className="flex items-center gap-2 text-sm">
            <a href="#planos" className="hidden px-3 py-1.5 text-zinc-400 hover:text-white sm:inline">Planos e Preços</a>
            <Link href="/login" className="rounded-lg px-3 py-1.5 text-zinc-300 hover:text-white">Login</Link>
            <Link href="/register" className="rounded-lg bg-gradient-to-r from-cyan-400 to-aether-500 px-3.5 py-1.5 font-semibold text-white shadow-[0_0_18px_-4px_rgba(34,211,238,0.8)]">
              Cadastrar
            </Link>
          </div>
        </nav>
      </header>

      {/* Hero */}
      <section className="relative isolate flex min-h-[100dvh] items-center justify-center px-4 pb-20 pt-28 sm:px-6">
        {/* Banner (official artwork), inverted onto the dark theme and faded behind the copy */}
        <div className="pointer-events-none absolute inset-0 -z-10">
          <Image
            src="/brand/aetheron-banner.jpg"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-contain object-center opacity-[0.18] [filter:invert(1)_hue-rotate(180deg)_saturate(1.4)] blur-[1px] scale-125"
          />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,9,12,0.35),rgba(8,9,12,0.92)_70%)]" />
          <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-b from-transparent to-void" />
          <div className="absolute left-1/2 top-1/3 h-[38rem] w-[38rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.12),rgba(139,92,246,0.12)_45%,transparent_70%)]" />
        </div>

        <div className="mx-auto flex max-w-5xl flex-col items-center text-center">
          <motion.div {...fade(0)}>
            <BrandSymbol size={132} glow priority />
          </motion.div>
          <motion.div {...fade(0.1)} className="mt-6">
            <BrandWordmark className="bg-gradient-to-r from-white via-cyan-100 to-violet-200 bg-clip-text text-3xl text-transparent sm:text-5xl" />
            <p className="mt-2 font-brand text-[10px] uppercase tracking-[0.35em] text-cyan-200/70 sm:text-xs">Integrated Technologies &amp; Robotics</p>
          </motion.div>

          <motion.h1 {...fade(0.2)} className="mt-10 max-w-4xl text-balance text-4xl font-bold leading-[1.08] tracking-tight sm:text-6xl">
            Construa{" "}
            <span className="bg-gradient-to-r from-cyan-300 via-aether-300 to-fuchsia-300 bg-clip-text text-transparent">SaaS, Firmware e CAD 3D</span>{" "}
            em minutos com o poder do Aetheron OS
          </motion.h1>

          <motion.p {...fade(0.3)} className="mt-6 max-w-2xl text-pretty text-base leading-relaxed text-zinc-300 sm:text-lg">
            Chega de perder semanas alternando entre dezenas de ferramentas. O Aetheron unifica o desenvolvimento autônomo em um único ecossistema
            inteligente que automatiza o seu fluxo de trabalho e muda a forma como você cria tecnologia.
          </motion.p>

          <motion.div {...fade(0.4)} className="mt-9 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/register"
              className="group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-cyan-400 via-aether-500 to-fuchsia-500 px-8 py-3.5 text-base font-semibold text-white shadow-[0_0_32px_-6px_rgba(34,211,238,0.9)] transition hover:shadow-[0_0_44px_-4px_rgba(168,85,247,0.95)] sm:w-auto"
            >
              <Rocket className="h-5 w-5" /> Cadastrar
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-300/40 bg-white/[0.03] px-8 py-3.5 text-base font-semibold text-cyan-100 backdrop-blur transition hover:border-cyan-200 hover:bg-white/[0.06] sm:w-auto"
            >
              <LogIn className="h-5 w-5" /> Login
            </Link>
          </motion.div>
          <motion.p {...fade(0.45)} className="mt-3 text-xs text-zinc-500">
            10 créditos grátis para começar · sem cartão de crédito
          </motion.p>

          <motion.div {...fade(0.55)} className="mt-14 grid w-full gap-4 sm:grid-cols-3">
            {VALUE_PROPS.map((v) => (
              <div key={v.title} className="glass p-5 text-left">
                <v.icon className="h-5 w-5 text-cyan-300" />
                <p className="mt-3 text-sm font-semibold text-white">{v.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-zinc-400">{v.text}</p>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* Problem → transformation */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-center text-3xl font-bold sm:text-4xl">Da sua rotina fragmentada a um fluxo autônomo</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-zinc-400">O Aetheron OS substitui a colagem de ferramentas por uma engine que entende o projeto inteiro.</p>
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-red-500/20 bg-red-500/[0.04] p-6">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-red-300">Antes</p>
            <ul className="mt-4 space-y-3">
              {PAINS.map((p) => (
                <li key={p} className="flex gap-3 text-zinc-300">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-red-400" /> {p}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-cyan-400/[0.06] to-aether-500/[0.08] p-6 shadow-glow">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">Com o Aetheron OS</p>
            <ul className="mt-4 space-y-3">
              {GAINS.map((g) => (
                <li key={g} className="flex gap-3 text-zinc-100">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" /> {g}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Divisions */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="flex items-center justify-center gap-2 text-sm text-aether-300">
          <Boxes className="h-4 w-4" /> Três divisões, uma engine: Aetheron Core
        </div>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {DIVISIONS.map((d) => (
            <div key={d.name} className="glass p-6">
              <d.icon className="h-6 w-6 text-aether-300" />
              <p className="mt-4 text-lg font-semibold">{d.name}</p>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{d.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="planos" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20 sm:px-6">
        <h2 className="text-center text-3xl font-bold sm:text-4xl">Planos e Preços</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-zinc-400">Cada geração concluída de SaaS, Firmware ou CAD 3D usa 1 crédito. Nos planos pagos, os créditos renovam todo mês; o Explorer traz 10 créditos de teste, uma única vez.</p>
        <div className="mt-12">
          <PlansGrid ctaHref="/register" />
        </div>
      </section>

      <footer className="border-t border-white/5 px-4 py-10 text-center text-xs text-zinc-500">
        <div className="mb-3 flex items-center justify-center gap-2">
          <BrandSymbol size={22} />
          <BrandWordmark className="text-[11px] text-zinc-300" />
        </div>
        © {new Date().getFullYear()} Aetheron Tech · Aetheron OS AI · Engine Aetheron Core
        <nav className="mt-3 flex justify-center gap-4" aria-label="Documentos legais">
          <Link href="/termos" className="hover:text-zinc-300">
            Termos de Serviço
          </Link>
          <Link href="/privacidade" className="hover:text-zinc-300">
            Política de Privacidade
          </Link>
          <a href="mailto:conradogodoi19@gmail.com" className="hover:text-zinc-300">
            Suporte e LGPD
          </a>
        </nav>
      </footer>
    </div>
  );
}
