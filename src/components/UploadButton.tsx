"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog";
import { Button } from "./ui/button";
import Dropzone from "react-dropzone";
import { Cloud, File, Loader2, X } from "lucide-react";
import { Progress } from "./ui/progress";
import { useUploadThing } from "@/lib/uploadthing";
import { useToast } from "./ui/use-toast";
import { trpc } from "@/app/_trpc/client";
import { useRouter } from "next/navigation";
import { planFor } from "@/config/stripe";

const UploadDropzone = ({ isSubscribed }: { isSubscribed: boolean }) => {
  const router = useRouter();
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isUpload, setIsUpload] = useState<boolean>(false);
  const [bgColor, setBgColor] = useState<string>("");
  const { toast } = useToast();

  const { maxFileSizeMB, pagesPerPdf } = planFor(isSubscribed);

  const fail = (description = "Por favor intenta de nuevo") => {
    setBgColor("bg-red-500");
    setUploadProgress(100);
    setIsUpload(false);
    toast({ title: "No se pudo subir el PDF", description, variant: "destructive" });
  };

  const { startUpload } = useUploadThing(
    isSubscribed ? "premiumPlanUploader" : "freePlanUploader",
    // El servidor explica por qué: límite del plan, sesión caducada…
    { onUploadError: (error) => fail(error.message) }
  );

  const { mutate: startPolling } = trpc.getFile.useMutation({
    onSuccess: (file) => {
      router.push(`/dashboard/${file.id}`);
    },
    // El aviso de Uploadthing puede tardar, pero no se pregunta para siempre
    retry: 40,
    retryDelay: 1000,
    onError: () => fail("El archivo subió, pero no llegó a tu cuenta. Inténtalo de nuevo."),
  });

  const startSimulatedProgress = () => {
    setUploadProgress(0);
    const interval = setInterval(() => {
      setUploadProgress((prevProgress) => {
        if (prevProgress >= 95) {
          clearInterval(interval);
          return prevProgress;
        }
        return prevProgress + 5;
      });
    }, 500);
    return interval;
  };

  return (
    <Dropzone
      preventDropOnDocument
      multiple={false}
      accept={{ "application/pdf": [".pdf"] }}
      maxSize={maxFileSizeMB * 1024 * 1024}
      disabled={isUploading}
      onDropRejected={([rejection]) => {
        const code = rejection?.errors[0]?.code;
        toast({
          title: "Ese archivo no se puede subir",
          description:
            code === "file-too-large"
              ? `Pesa más de ${maxFileSizeMB} MB, el máximo de tu plan.`
              : code === "too-many-files"
                ? "Sube los PDF de uno en uno."
                : "Solo se admiten archivos PDF.",
          variant: "destructive",
        });
      }}
      onDropAccepted={async (acceptedFiles) => {
        setIsUploading(true);
        const progressInterval = startSimulatedProgress();
        const key = (await startUpload(acceptedFiles).catch(() => fail()))?.[0]?.key;
        clearInterval(progressInterval);
        setIsUploading(false);
        // Si no hay clave, onUploadError ya ha avisado
        if (!key) return;

        setBgColor("bg-green-500");
        setUploadProgress(100);
        setIsUpload(true);
        startPolling({ key });
      }}
    >
      {({ getRootProps, getInputProps, acceptedFiles }) => (
        <div
          {...getRootProps()}
          className="border h-64 m-4 border-gray-300 rounded-lg"
        >
          <div className="flex items-center justify-center h-full w-full">
            <label
              htmlFor="dropzone-file"
              className="flex flex-col items-center justify-center w-full h-full rounded-lg cursor-pointer transition duration-300 bg-gray-50 hover:bg-gray-100 "
            >
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                <Cloud className="h-8 w-8 text-zinc-700 mb-2" />
                <p className="mb-2 text-sm text-zinc-600">
                  <span className="font-semibold text-zinc-900 ">
                    Click para cargar un PDF
                  </span>{" "}
                  o arrastra y suelta
                </p>
                <p className="text-xs text-zinc-500">
                  PDF de hasta {maxFileSizeMB} MB y {pagesPerPdf} páginas
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Es una demostración: no subas documentos confidenciales
                </p>
              </div>
              {acceptedFiles && acceptedFiles[0] ? (
                <div className="max-w-xs bg-white flex items-center rounded-md overflow-hidden outline outline-[1px] outline-zinc-200 divide-x divide-zinc-200">
                  <div className="px-3 py-2 h-full grid place-items-center">
                    <File className="h-6 w-6 text-blue-600" />
                  </div>
                  <div className="px-3 py-2 h-full text-sm truncate">
                    {acceptedFiles[0].name}
                  </div>
                </div>
              ) : null}
              {isUploading || uploadProgress > 0 ? (
                <div className="w-full mt-4 max-w-xs mx-auto">
                  <Progress
                    indicatorColor={uploadProgress === 100 ? bgColor : ""}
                    value={uploadProgress}
                    className="h-1 w-full bg-zinc-200"
                  />
                  {uploadProgress === 100 ? (
                    isUpload ? (
                      <div className="flex gap-1 items-center justify-center text-sm text-zinc-700 text-center pt-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Cargando...
                      </div>
                    ) : (
                      <div className="flex gap-1 items-center justify-center text-sm text-zinc-700 text-center pt-2">
                        <X className="h-4 w-4" />
                        Ocurrió un error...
                      </div>
                    )
                  ) : null}
                </div>
              ) : null}

              <input
                {...getInputProps()}
                aria-label="Elegir un PDF"
              />
            </label>
          </div>
        </div>
      )}
    </Dropzone>
  );
};

const UploadButton = ({ isSubscribed }: { isSubscribed: boolean }) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(v) => {
        if (!v) {
          setIsOpen(v);
        }
      }}
    >
      <DialogTrigger onClick={() => setIsOpen(true)} asChild>
        <Button>Subir PDF</Button>
      </DialogTrigger>
      <DialogContent>
        <UploadDropzone isSubscribed={isSubscribed} />
      </DialogContent>
    </Dialog>
  );
};

export default UploadButton;
