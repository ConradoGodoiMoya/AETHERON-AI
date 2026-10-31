import { Suspense } from "react";
import { LoginForm } from "../login/LoginForm";

export const metadata = { title: "Cadastrar · AETHERON" };

export default function RegisterPage() {
  return (
    <Suspense>
      <LoginForm intent="signup" />
    </Suspense>
  );
}
