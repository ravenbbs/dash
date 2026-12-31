import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, mocks, reset, session } from "./fake";

vi.mock("@/db", () => mocks.db());
vi.mock("@kinde-oss/kinde-auth-nextjs/server", () => mocks.kinde());
process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_prueba";

const { stripe, confirmCheckout, getUserSubscriptionPlan } = await import("@/lib/stripe");
const { POST } = await import("@/app/api/webhooks/stripe/route");
const { PREMIUM } = await import("@/config/stripe");

const PRICE = PREMIUM.price.priceIds.test;
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
let subscription: Record<string, any>;
const retrieve = vi.spyOn(stripe.subscriptions, "retrieve").mockImplementation((async () => subscription) as any);
const checkout = vi.spyOn(stripe.checkout.sessions, "retrieve");

const send = (type: string, object: unknown, secret = "whsec_prueba") => {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object } });
  return POST(new Request("http://x", { method: "POST", body: payload, headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret }) } }));
};
const user = () => db.user.rows[0];

beforeEach(async () => {
  reset();
  retrieve.mockClear();
  await db.user.create({ data: { id: "u1", email: "u1@ejemplo.com", stripePriceId: null, stripeSubscriptionId: null, stripeCurrentPeriodEnd: null, stripeCustomerId: null } });
  subscription = { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, current_period_end: now() + 30 * DAY, items: { data: [{ price: { id: PRICE } }] }, metadata: { userId: "u1" } };
});

describe("webhook de Stripe", () => {
  it("rechaza avisos sin firma o con una firma falsa", async () => {
    expect((await POST(new Request("http://x", { method: "POST", body: "{}" }))).status).toBe(400);
    expect((await send("checkout.session.completed", { subscription: "sub_1", metadata: { userId: "u1" } }, "whsec_otro")).status).toBe(400);
    expect(user().stripeSubscriptionId).toBeNull();
  });
  it("activa Premium con el primer pago", async () => {
    await send("checkout.session.completed", { subscription: "sub_1", metadata: { userId: "u1" } });
    expect((await getUserSubscriptionPlan()).slug).toBe("premium");
  });
  it.each([["antigua", { subscription: "sub_1" }], ["nueva", { parent: { subscription_details: { subscription: "sub_1" } } }]])("registra la renovación con la forma %s de la factura", async (_, invoice) => {
    await send("checkout.session.completed", { subscription: "sub_1", metadata: { userId: "u1" } });
    subscription.current_period_end = now() + 60 * DAY;
    await send("invoice.payment_succeeded", invoice);
    expect(user().stripeCurrentPeriodEnd.getTime()).toBe(subscription.current_period_end * 1000);
  });
  it("quita Premium al cancelar, pero no por un aviso atrasado de otra suscripción", async () => {
    await send("checkout.session.completed", { subscription: "sub_1", metadata: { userId: "u1" } });
    subscription = { ...subscription, id: "sub_vieja", status: "canceled" };
    await send("customer.subscription.deleted", { id: "sub_vieja" });
    expect(user().stripeSubscriptionId).toBe("sub_1");
    subscription = { ...subscription, id: "sub_1" };
    await send("customer.subscription.deleted", { id: "sub_1" });
    expect((await getUserSubscriptionPlan()).isSubscribed).toBe(false);
  });
});

describe("sin webhook", () => {
  it("activa Premium al volver del pago", async () => {
    checkout.mockResolvedValue({ status: "complete", subscription: "sub_1", metadata: { userId: "u1" } } as any);
    expect(await confirmCheckout("cs_1", "u1")).toBe(true);
    expect((await getUserSubscriptionPlan()).slug).toBe("premium");
  });
  it("no acepta el pago de otra persona ni uno sin terminar", async () => {
    checkout.mockResolvedValue({ status: "complete", subscription: "sub_1", metadata: { userId: "otra" } } as any);
    expect(await confirmCheckout("cs_1", "u1")).toBe(false);
    checkout.mockResolvedValue({ status: "open", subscription: null, metadata: { userId: "u1" } } as any);
    expect(await confirmCheckout("cs_1", "u1")).toBe(false);
    expect(user().stripeSubscriptionId).toBeNull();
  });
  it("si parece caducada, pregunta a Stripe por si se renovó", async () => {
    Object.assign(user(), { stripeSubscriptionId: "sub_1", stripePriceId: PRICE, stripeCurrentPeriodEnd: new Date(Date.now() - 5 * DAY * 1000) });
    expect((await getUserSubscriptionPlan()).isSubscribed).toBe(true);
  });
  it("si se canceló, la olvida y no vuelve a preguntar", async () => {
    Object.assign(user(), { stripeSubscriptionId: "sub_1", stripePriceId: PRICE, stripeCurrentPeriodEnd: new Date(Date.now() - 5 * DAY * 1000) });
    subscription.status = "canceled";
    expect((await getUserSubscriptionPlan()).isSubscribed).toBe(false);
    await getUserSubscriptionPlan();
    expect(retrieve).toHaveBeenCalledTimes(1);
  });
  it("un fallo de Stripe no tira la página", async () => {
    Object.assign(user(), { stripeSubscriptionId: "sub_1", stripePriceId: PRICE, stripeCurrentPeriodEnd: new Date(Date.now() + DAY * 1000) });
    retrieve.mockRejectedValueOnce(new Error("caído"));
    expect((await getUserSubscriptionPlan()).slug).toBe("premium");
  });
});

it("sin sesión, plan gratuito", async () => {
  session.user = null;
  expect((await getUserSubscriptionPlan()).slug).toBe("free");
});
