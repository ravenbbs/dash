import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { privateProcedure, publicProcedure, router } from "./trpc";
import { TRPCError } from "@trpc/server";
import { db } from "@/db";
import { z } from "zod";
import { INFINITE_QUERY_LIMIT } from "@/config/infinite-query";
import { getUserSubscriptionPlan, premiumPriceId, stripe } from "@/lib/stripe";
import { deleteChunks } from "@/lib/pinecone";
import { DELETED, visible } from "@/lib/usage";
import { UTApi } from "uploadthing/server";

/** Un PDF que lleva más que esto procesándose se quedó a medias. */
const STUCK = 3 * 60_000;
const siteUrl =
  process.env.NODE_ENV === "production" ? "https://dash-sass.vercel.app" : `http://localhost:${process.env.PORT ?? 3000}`;

export const appRouter = router({
  authCallback: publicProcedure.query(async () => {
    const { getUser } = getKindeServerSession();
    const user = await getUser();

    if (!user?.id || !user.email) {
      throw new TRPCError({ code: "UNAUTHORIZED" });
    }

    // check if the user is in the database
    const dbUser = await db.user.findFirst({
      where: {
        id: user.id,
      },
    });
    if (!dbUser) {
      // create user in db
      await db.user.create({
        data: {
          id: user.id,
          email: user.email,
        },
      });
    }

    return { success: true };
  }),
  getUserFiles: privateProcedure.query(async ({ ctx }) => {
    const { userId } = ctx;

    return await db.file.findMany({
      where: {
        userId,
        ...visible,
      },
      orderBy: {
        createdAt: "desc",
      },
      include: {
        _count: { select: { messages: true } },
      },
    });
  }),
  getFileUploadStatus: privateProcedure
    .input(z.object({ fileId: z.string() }))
    .query(async ({ input, ctx }) => {
      const file = await db.file.findFirst({
        where: {
          id: input.fileId,
          userId: ctx.userId,
        },
      });

      if (!file) return { status: "PENDING" as const };

      if (file.uploadStatus === "PROCESSING" && file.updatedAt.getTime() < Date.now() - STUCK) {
        await db.file.update({ where: { id: file.id }, data: { uploadStatus: "FAILED" } });
        return { status: "FAILED" as const };
      }

      return { status: file.uploadStatus };
    }),
  getFile: privateProcedure
    .input(z.object({ key: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { userId } = ctx;

      const file = await db.file.findFirst({
        where: {
          key: input.key,
          userId,
        },
      });

      if (!file) throw new TRPCError({ code: "NOT_FOUND" });

      return file;
    }),
  deleteFile: privateProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { userId } = ctx;

      const file = await db.file.findFirst({
        where: {
          id: input.id,
          userId,
          ...visible,
        },
      });

      if (!file) throw new TRPCError({ code: "NOT_FOUND" });
      await db.$transaction([
        db.message.deleteMany({ where: { fileId: file.id } }),
        db.file.update({ where: { id: file.id }, data: DELETED }),
      ]);

      // El PDF y su índice también se borran. Si algo falla, el archivo
      // ya no aparece en la cuenta y solo queda anotado en los registros.
      const cleanup = await Promise.allSettled([
        deleteChunks(file.id),
        new UTApi().deleteFiles(file.key),
      ]);
      for (const result of cleanup) {
        if (result.status === "rejected") {
          console.error("No se pudo limpiar el archivo", result.reason);
        }
      }

      return file;
    }),
  createStripeSession: privateProcedure.mutation(async ({ ctx }) => {
    const { userId } = ctx;
    const billingUrl = `${siteUrl}/dashboard/billing`;

    const dbUser = await db.user.findUnique({ where: { id: userId } });
    if (!dbUser) throw new TRPCError({ code: "UNAUTHORIZED" });

    const plan = await getUserSubscriptionPlan();

    try {
      if (plan.isSubscribed && dbUser.stripeCustomerId) {
        const portal = await stripe.billingPortal.sessions.create({
          customer: dbUser.stripeCustomerId,
          return_url: billingUrl,
        });
        return { url: portal.url };
      }

      const price = premiumPriceId();
      if (!price) throw new Error("falta el precio de producción en src/config/stripe.ts");

      const checkout = await stripe.checkout.sessions.create({
        mode: "subscription",
        // Solo tarjeta: PayPal hay que activarlo antes en Stripe y, si no lo está, el pago no se abre
        payment_method_types: ["card"],
        line_items: [{ price, quantity: 1 }],
        customer_email: dbUser.email,
        success_url: `${billingUrl}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${siteUrl}/pricing`,
        metadata: { userId },
        // También en la suscripción, para reconocer a la persona en cada renovación
        subscription_data: { metadata: { userId } },
      });
      return { url: checkout.url };
    } catch (error) {
      // El detalle va a los registros; a la persona, un mensaje que le sirva
      console.error("Stripe no pudo abrir el pago", error);
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "No pudimos abrir la página de pago. Inténtalo más tarde.",
      });
    }
  }),
  getFileMessages: privateProcedure
    .input(
      z.object({
        limit: z.number().min(1).max(100).nullish(),
        cursor: z.string().nullish(),
        fileId: z.string(),
      })
    )
    .query(async ({ ctx, input }) => {
      const { userId } = ctx;
      const { fileId, cursor } = input;
      const limit = input.limit ?? INFINITE_QUERY_LIMIT;

      const file = await db.file.findFirst({
        where: {
          id: fileId,
          userId,
        },
      });

      if (!file) throw new TRPCError({ code: "NOT_FOUND" });

      const messages = await db.message.findMany({
        take: limit + 1,
        where: {
          fileId,
        },
        orderBy: {
          createdAt: "desc",
        },
        cursor: cursor ? { id: cursor } : undefined,
        select: {
          id: true,
          isUserMessage: true,
          createdAt: true,
          text: true,
        },
      });

      let nextCursor: typeof cursor | undefined = undefined;
      if (messages.length > limit) {
        const nextItem = messages.pop();
        nextCursor = nextItem?.id;
      }

      return {
        messages,
        nextCursor,
      };
    }),
});

export type AppRouter = typeof appRouter;