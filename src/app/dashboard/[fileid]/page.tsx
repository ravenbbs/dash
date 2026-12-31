import ChatWrapper from "@/components/chat/ChatWrapper";
import PdfRenderer from "@/components/PdfRenderer";
import { db } from "@/db";
import { visible } from "@/lib/usage";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { notFound, redirect } from "next/navigation";

interface PageProps {
  params: Promise<{
    fileid: string;
  }>;
}

const Page = async ({ params }: PageProps) => {
  const { fileid } = await params;

  const { getUser } = getKindeServerSession();
  const user = await getUser();

  if (!user || !user?.id) redirect(`/auth-callback?origin=dashboard/${fileid}`);

  // database call
  const file = await db.file.findFirst({
    where: {
      id: fileid,
      userId: user.id,
      ...visible,
    },
  });

  if (!file) notFound();

  return (
    <div className="flex-1 justify-between flex flex-col h-[calc(100vh-3.5rem)]">
      <div className="mx-auto w-full max-w-7xl grow lg:flex xl:px-2">
        {/* left side */}
        <div className="flex-1 xl:flex">
          <div className="px-4 py-6 sm:px-6 lg:px-8 xl:flex-1 xl:px-6">
            {file.uploadStatus === "FAILED" ? (
              <p className="rounded-md bg-white p-6 text-center text-sm text-zinc-500 shadow">
                Este PDF no se pudo preparar y ya no está guardado.
              </p>
            ) : (
              <PdfRenderer url={file.url} />
            )}
          </div>
        </div>
        <div className="shrink-0 flex-[0.75] border-t border-gray-200 lg:w-96 lg:border-l lg:border-t-0">
          <ChatWrapper fileId={file.id} />
        </div>
      </div>
    </div>
  );
};

export default Page;
