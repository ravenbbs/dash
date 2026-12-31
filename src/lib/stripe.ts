import { FREE, PREMIUM, planFor } from "@/config/stripe";
import { db } from "@/db";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import Stripe from "stripe";

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "", {
  apiVersion: "2023-10-16",
  typescript: true,
});

/** Con una clave de prueba nadie paga de verdad: se usan tarjetas ficticias. */
export const isTestMode = () => !process.env.STRIPE_SECRET_KEY?.includes("_live_");

export const premiumPriceId = () =>
  isTestMode() ? PREMIUM.price.priceIds.test : PREMIUM.price.priceIds.production;

const DAY = 86_400_000;
const idOf = (x: string | { id: string }) => (typeof x === "string" ? x : x.id);

/**
 * Copia en la base de datos el estado de una suscripción de Stripe.
 * La usan el webhook, la vuelta del pago y la comprobación al caducar, así que
 * da igual cuál llegue antes o que llegue dos veces.
 */
export async function syncSubscription(subscriptionId: string, userId?: string) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const owner = userId ?? subscription.metadata?.userId;
  const where = owner ? { id: owner } : { stripeSubscriptionId: subscription.id };

  if (subscription.status === "active" || subscription.status === "trialing") {
    // updateMany no falla si la suscripción aún no está guardada
    await db.user.updateMany({
      where,
      data: {
        stripeSubscriptionId: subscription.id,
        stripeCustomerId: idOf(subscription.customer),
        stripePriceId: subscription.items.data[0]?.price.id,
        stripeCurrentPeriodEnd: new Date(subscription.current_period_end * 1000),
      },
    });
  } else if (["canceled", "unpaid", "incomplete_expired"].includes(subscription.status)) {
    // Solo si sigue siendo la suya: un aviso atrasado no quita una suscripción nueva
    await db.user.updateMany({
      where: { stripeSubscriptionId: subscription.id },
      data: { stripeSubscriptionId: null, stripePriceId: null, stripeCurrentPeriodEnd: null },
    });
  }
  return subscription;
}

/** Activa el plan al volver del pago, sin esperar al webhook. */
export async function confirmCheckout(sessionId: string, userId: string): Promise<boolean> {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    // El identificador viene en la dirección: hay que comprobar que el pago es suyo
    if (session.metadata?.userId !== userId || session.status !== "complete" || !session.subscription) return false;
    await syncSubscription(idOf(session.subscription), userId);
    return true;
  } catch (error) {
    console.error("No se pudo confirmar el pago", error);
    return false;
  }
}

const freePlan = {
  ...FREE,
  stripeSubscriptionId: null,
  stripeCurrentPeriodEnd: null,
  stripeCustomerId: null,
  isSubscribed: false,
  isCanceled: false,
};

export async function getUserSubscriptionPlan() {
  const { getUser } = getKindeServerSession();
  const user = await getUser();
  if (!user?.id) return freePlan;

  const find = () => db.user.findUnique({ where: { id: user.id } });
  let dbUser = await find();
  if (!dbUser) return freePlan;

  const valid = () =>
    Boolean(
      dbUser?.stripePriceId &&
        dbUser.stripeCurrentPeriodEnd &&
        // Un día de margen, por si el cobro de la renovación se retrasa
        dbUser.stripeCurrentPeriodEnd.getTime() + DAY > Date.now()
    );

  let isCanceled = false;
  if (dbUser.stripeSubscriptionId) {
    try {
      if (valid()) {
        const subscription = await stripe.subscriptions.retrieve(dbUser.stripeSubscriptionId);
        isCanceled = subscription.cancel_at_period_end;
      } else {
        // Caducada según nuestros datos: puede que se renovara y el aviso se perdiera
        const subscription = await syncSubscription(dbUser.stripeSubscriptionId, user.id);
        isCanceled = subscription.cancel_at_period_end;
        dbUser = (await find()) ?? dbUser;
      }
    } catch (error) {
      // Esta función se usa en todas las páginas: un fallo de Stripe no puede tirarlas
      console.error("No se pudo consultar la suscripción", error);
    }
  }

  const isSubscribed = valid();
  return {
    ...planFor(isSubscribed),
    stripeSubscriptionId: dbUser.stripeSubscriptionId,
    stripeCurrentPeriodEnd: dbUser.stripeCurrentPeriodEnd,
    stripeCustomerId: dbUser.stripeCustomerId,
    isSubscribed,
    isCanceled: isSubscribed && isCanceled,
  };
}
