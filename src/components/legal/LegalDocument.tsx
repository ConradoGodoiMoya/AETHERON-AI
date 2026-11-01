import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { BrandSymbol, BrandWordmark } from "@/components/brand/Brand";

/**
 * Renders the legal Markdown documents in src/content/legal at build time.
 * Supports the subset those documents use: headings, paragraphs, lists, tables, rules,
 * **bold** and [links](/path) — no runtime parser or HTML injection.
 */

function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\[(.+?)\]\((.+?)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) {
      out.push(
        <strong key={`${key}-b${i++}`} className="font-semibold text-zinc-100">
          {m[1]}
        </strong>,
      );
    } else {
      const href = m[3];
      out.push(
        href.startsWith("/") ? (
          <Link key={`${key}-l${i++}`} href={href} className="text-aether-300 underline underline-offset-2 hover:text-aether-200">
            {m[2]}
          </Link>
        ) : (
          <a key={`${key}-l${i++}`} href={href} rel="noopener noreferrer" target="_blank" className="text-aether-300 underline underline-offset-2">
            {m[2]}
          </a>
        ),
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function render(markdown: string): React.ReactNode[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `k${i}`;
    if (!line.trim()) {
      i++;
    } else if (line.startsWith("# ")) {
      blocks.push(
        <h1 key={key} className="font-brand text-2xl font-bold tracking-wide text-white sm:text-3xl">
          {line.slice(2)}
        </h1>,
      );
      i++;
    } else if (line.startsWith("## ")) {
      const text = line.slice(3);
      const id = text
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      blocks.push(
        <h2 key={key} id={id} className="mt-10 scroll-mt-20 text-lg font-semibold text-aether-200">
          {text}
        </h2>,
      );
      i++;
    } else if (line.startsWith("### ")) {
      blocks.push(
        <h3 key={key} className="mt-6 text-base font-semibold text-zinc-100">
          {line.slice(4)}
        </h3>,
      );
      i++;
    } else if (line.trim() === "---") {
      blocks.push(<hr key={key} className="my-8 border-white/10" />);
      i++;
    } else if (line.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) items.push(lines[i++].slice(2));
      blocks.push(
        <ul key={key} className="my-3 list-disc space-y-1.5 pl-6 marker:text-aether-400">
          {items.map((t, j) => (
            <li key={j}>{inline(t, `${key}-${j}`)}</li>
          ))}
        </ul>,
      );
    } else if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        const cells = lines[i]
          .split("|")
          .slice(1, -1)
          .map((c) => c.trim());
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={key} className="my-4 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="bg-white/[0.04] text-zinc-200">
              <tr>
                {head.map((c, j) => (
                  <th key={j} className="px-3 py-2 font-semibold">
                    {inline(c, `${key}-h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri} className="border-t border-white/5">
                  {r.map((c, j) => (
                    <td key={j} className="px-3 py-2 align-top">
                      {inline(c, `${key}-${ri}-${j}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#|- |\||---)/.test(lines[i])) para.push(lines[i++]);
      blocks.push(
        <p key={key} className="my-3">
          {inline(para.join(" "), key)}
        </p>,
      );
    }
  }
  return blocks;
}

export function LegalDocument({ file }: { file: "termos-de-servico" | "politica-de-privacidade" }) {
  const markdown = readFileSync(join(process.cwd(), "src", "content", "legal", `${file}.md`), "utf8");
  return (
    <main className="min-h-dvh px-4 py-10 sm:py-14">
      <article className="mx-auto max-w-3xl text-[15px] leading-relaxed text-zinc-300">
        <header className="mb-8 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Aetheron — início">
            <BrandSymbol size={32} />
            <BrandWordmark className="text-xs text-zinc-100" />
          </Link>
          <nav className="flex gap-4 text-xs">
            <Link href="/termos" className={file === "termos-de-servico" ? "text-aether-200" : "text-zinc-500 hover:text-zinc-200"}>
              Termos de Serviço
            </Link>
            <Link href="/privacidade" className={file === "politica-de-privacidade" ? "text-aether-200" : "text-zinc-500 hover:text-zinc-200"}>
              Privacidade
            </Link>
          </nav>
        </header>
        {render(markdown)}
      </article>
    </main>
  );
}
