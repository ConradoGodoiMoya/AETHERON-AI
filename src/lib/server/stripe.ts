import "server-only";
import Stripe from "stripe";
import { serverEnv } from "./env";

let stripe: Stripe | null = null;

/** Server-only Stripe client (STRIPE_SECRET_KEY). Null when Stripe is not configured. */
export function getStripe(): Stripe | null {
  if (!serverEnv.stripeSecretKey) return null;
  stripe ??= new Stripe(serverEnv.stripeSecretKey, { maxNetworkRetries: 2, timeout: 20_000 });
  return stripe;
}
