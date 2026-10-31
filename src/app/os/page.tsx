import { OsShell } from "@/components/os/OsShell";
import { OsStoreProvider } from "@/lib/store/os";

export const metadata = { title: "AETHERON OS · Construtor de SaaS" };

export default function OsPage() {
  return (
    <OsStoreProvider workspace="saas">
      <OsShell />
    </OsStoreProvider>
  );
}
