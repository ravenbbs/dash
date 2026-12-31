import { stripe, syncSubscription } from "@/lib/stripe";
import type Stripe from "stripe";

/** Según la versión de la API del webhook, la factura guarda la suscripción en un sitio u otro. */
const subscriptionOf = (event: Stripe.Event): string | undefined => {
  const object = event.data.object as unknown as Record<string, any>;
  const value =
    event.type.startsWith("customer.subscription.")
      ? object.id
      : object.subscription ?? object.parent?.subscription_details?.subscription;
  return typeof value === "string" ? value : value?.id;
};

const HANDLED = new Set([
  "checkout.session.completed",
  "invoice.payment_succeeded",
  "customer.subscription.updated",
  "customer.subscription.deleted",
]);

export async function POST(request: Request) {
  const body = await request.text();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("Falta STRIPE_WEBHOOK_SECRET");
    return new Response("Webhook sin configurar", { status: 500 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return new Response("Firma no válida", { status: 400 });
  }

  const subscription = HANDLED.has(event.type) ? subscriptionOf(event) : undefined;
  if (subscription) {
    const userId =
      event.type === "checkout.session.completed"
        ? (event.data.object as Stripe.Checkout.Session).metadata?.userId
        : undefined;
    // Si falla, Stripe recibe un error y vuelve a intentarlo
    await syncSubscription(subscription, userId);
  }

  return new Response(null, { status: 200 });
}
