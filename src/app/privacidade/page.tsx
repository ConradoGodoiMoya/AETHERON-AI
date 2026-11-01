import { LegalDocument } from "@/components/legal/LegalDocument";

export const metadata = { title: "Política de Privacidade · AETHERON OS", description: "Como a Aetheron OS trata dados pessoais (LGPD e GDPR)." };

export default function PrivacyPage() {
  return <LegalDocument file="politica-de-privacidade" />;
}
