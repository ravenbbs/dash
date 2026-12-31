import { FREE, PREMIUM, planFor } from "@/config/stripe";
import { db } from "@/db";
import { splitPages } from "@/lib/chunks";
import { PdfError, download, readPdf } from "@/lib/pdf";
import { deleteChunks, saveChunks } from "@/lib/pinecone";
import { getUserSubscriptionPlan } from "@/lib/stripe";
import { startOfMonth, uploadProblem } from "@/lib/usage";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UTApi, UploadThingError } from "uploadthing/server";

const f = createUploadthing();

const authorize = async ({ premiumOnly }: { premiumOnly: boolean }) => {
  const { getUser } = getKindeServerSession();
  const user = await getUser();
  if (!user?.id) throw new UploadThingError("Inicia sesión para subir un PDF");

  const { isSubscribed } = await getUserSubscriptionPlan();
  if (premiumOnly && !isSubscribed) {
    throw new UploadThingError("Este tamaño de archivo requiere el plan Premium");
  }

  const plan = planFor(isSubscribed);
  const problem = await uploadProblem(user.id, plan);
  if (problem) throw new UploadThingError(problem);

  return { userId: user.id, slug: plan.slug };
};

const onUploadComplete = async ({
  metadata,
  file,
}: {
  metadata: Awaited<ReturnType<typeof authorize>>;
  file: { key: string; name: string; url: string };
}) => {
  if (await db.file.findFirst({ where: { key: file.key } })) return;

  const plan = planFor(metadata.slug === PREMIUM.slug);
  const url = `https://utfs.io/f/${file.key}`;

  const created = await db.file.create({
    data: {
      key: file.key,
      name: file.name.slice(0, 200),
      userId: metadata.userId,
      url,
      uploadStatus: "PROCESSING",
    },
  });

  try {
    // Varias subidas a la vez pasan todas el primer control: aquí ya están contadas
    const month = await db.file.count({
      where: { userId: metadata.userId, createdAt: { gte: startOfMonth(), lte: created.createdAt } },
    });
    if (month > plan.quota) throw new PdfError("supera los PDF permitidos este mes");

    const bytes = await download(url, plan.maxFileSizeMB * 1024 * 1024);
    const pages = await readPdf(bytes, plan.pagesPerPdf);
    await saveChunks(created.id, splitPages(pages));

    await db.file.update({ data: { uploadStatus: "SUCCESS" }, where: { id: created.id } });
  } catch (error) {
    if (error instanceof PdfError) console.warn(`PDF ${created.id} rechazado: ${error.message}`);
    else console.error(`No se pudo procesar el PDF ${created.id}`, error);

    await db.file.update({ data: { uploadStatus: "FAILED" }, where: { id: created.id } });
    // Un archivo que no se puede usar no debe ocupar sitio
    await Promise.allSettled([new UTApi().deleteFiles(file.key), deleteChunks(created.id)]);
  }
};

export const ourFileRouter = {
  freePlanUploader: f({ pdf: { maxFileSize: `${FREE.maxFileSizeMB}MB`, maxFileCount: 1 } })
    .middleware(() => authorize({ premiumOnly: false }))
    .onUploadComplete(onUploadComplete),
  premiumPlanUploader: f({ pdf: { maxFileSize: `${PREMIUM.maxFileSizeMB}MB`, maxFileCount: 1 } })
    .middleware(() => authorize({ premiumOnly: true }))
    .onUploadComplete(onUploadComplete),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
