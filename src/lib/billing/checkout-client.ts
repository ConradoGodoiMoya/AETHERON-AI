"use client";

type Result<T> = { success: true; data: T } | { success: false; error: string };

async function post(path: string, body?: unknown): Promise<Result<{ url: string }>> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const json = (await res.json()) as Result<{ url: string }>;
    if (!res.ok && json.success) return { success: false, error: "Falha inesperada." };
    return json;
  } catch {
    return { success: false, error: "Sem conexão. Verifique sua internet e tente novamente." };
  }
}

/** Opens the Stripe Checkout page for a credit pack or a monthly plan. */
export async function startCheckout(item: { kind: "pack"; packId: string } | { kind: "plan"; planId: string }): Promise<Result<{ url: string }>> {
  const result = await post("/api/checkout/session", item);
  if (result.success) window.location.assign(result.data.url);
  return result;
}

/** Opens the Stripe Billing Portal (card, plan change, cancellation). */
export async function openBillingPortal(): Promise<Result<{ url: string }>> {
  const result = await post("/api/checkout/portal");
  if (result.success) window.location.assign(result.data.url);
  return result;
}
