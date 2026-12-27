import { db } from "@/db";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { PDFLoader } from "langchain/document_loaders/fs/pdf";
import { PineconeStore } from "@langchain/pinecone";
import { createEmbeddings } from "@/lib/ai";
import { pinecone } from "@/lib/pinecone";
import { getUserSubscriptionPlan } from "@/lib/stripe";
import { PLANS } from "@/config/stripe";

const f = createUploadthing();

const getPlan = (isSubscribed: boolean) =>
  PLANS.find((plan) => plan.slug === (isSubscribed ? "premium" : "free"))!;

const authorize = async ({ premiumOnly }: { premiumOnly: boolean }) => {
  const { getUser } = getKindeServerSession();
  const user = await getUser();

  if (!user?.id) throw new UploadThingError("Inicia sesión para subir un PDF");

  const { isSubscribed } = await getUserSubscriptionPlan();

  if (premiumOnly && !isSubscribed) {
    throw new UploadThingError("Este tamaño de archivo requiere el plan Premium");
  }

  const plan = getPlan(isSubscribed);

  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);

  const uploadedThisMonth = await db.file.count({
    where: { userId: user.id, createdAt: { gte: startOfMonth } },
  });

  if (uploadedThisMonth >= plan.quota) {
    throw new UploadThingError(
      `Tu plan permite ${plan.quota} PDF al mes y ya los has usado`
    );
  }

  return { userId: user.id, pagesPerPdf: plan.pagesPerPdf };
};

const onUploadComplete = async ({
  metadata,
  file,
}: {
  metadata: Awaited<ReturnType<typeof authorize>>;
  file: {
    key: string;
    name: string;
    url: string;
  };
}) => {
  const isFileExist = await db.file.findFirst({
    where: {
      key: file.key,
    },
  });

  if (isFileExist) return;

  const url = `https://utfs.io/f/${file.key}`;

  const createdFile = await db.file.create({
    data: {
      key: file.key,
      name: file.name,
      userId: metadata.userId,
      url,
      uploadStatus: "PROCESSING",
    },
  });

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`No se pudo leer el PDF (${response.status})`);
    }

    const pages = await new PDFLoader(await response.blob()).load();

    if (pages.length > metadata.pagesPerPdf) {
      throw new Error("El PDF supera las páginas permitidas para el plan");
    }

    await PineconeStore.fromDocuments(
      pages,
      createEmbeddings(),
      {
        pineconeIndex: pinecone.index("dash"),
        namespace: createdFile.id,
      }
    );

    await db.file.update({
      data: {
        uploadStatus: "SUCCESS",
      },
      where: {
        id: createdFile.id,
      },
    });
  } catch (error) {
    console.error("No se pudo procesar el PDF", error);
    await db.file.update({
      data: {
        uploadStatus: "FAILED",
      },
      where: {
        id: createdFile.id,
      },
    });
  }
};

export const ourFileRouter = {
  freePlanUploader: f({ pdf: { maxFileSize: "4MB" } })
    .middleware(() => authorize({ premiumOnly: false }))
    .onUploadComplete(onUploadComplete),
  premiumPlanUploader: f({ pdf: { maxFileSize: "16MB" } })
    .middleware(() => authorize({ premiumOnly: true }))
    .onUploadComplete(onUploadComplete),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
