// Única fuente de los límites: los usan el servidor, la página de precios y los avisos.
export const PLANS = [
  {
    name: "Gratuito",
    slug: "free",
    /** PDF que se pueden subir cada mes y tener guardados a la vez. */
    quota: 10,
    pagesPerPdf: 5,
    maxFileSizeMB: 4,
    messagesPerDay: 30,
    /** Fragmentos del PDF que recibe el modelo con cada pregunta. */
    contextChunks: 4,
    price: {
      amount: 0,
      priceIds: {
        test: "",
        production: "",
      },
    },
  },
  {
    name: "Premium",
    slug: "premium",
    quota: 20,
    pagesPerPdf: 25,
    maxFileSizeMB: 8,
    messagesPerDay: 100,
    contextChunks: 8,
    price: {
      amount: 7.99,
      priceIds: {
        test: "price_1OteOORwwXJENbBzrP2T0hga",
        production: "",
      },
    },
  },
] as const;

export type Plan = (typeof PLANS)[number];
export const FREE: Plan = PLANS[0];
export const PREMIUM: Plan = PLANS[1];
export const planFor = (isSubscribed: boolean): Plan => (isSubscribed ? PREMIUM : FREE);
