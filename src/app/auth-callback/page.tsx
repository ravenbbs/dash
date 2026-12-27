"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { trpc } from "../_trpc/client";
import { Loader2 } from "lucide-react";
import { Suspense, useEffect } from "react";


const AuthCallback = () => {
  const router = useRouter();

  const searchParams = useSearchParams();
  const origin = searchParams.get("origin");

  const { data, error } = trpc.authCallback.useQuery(undefined);
  useEffect(() => {
    if (data?.success) {
      // Solo rutas propias del panel, para que nadie use el enlace para llevar a otra web
      router.push(origin?.startsWith("dashboard") ? `/${origin}` : "/dashboard");
    } else if (error?.data?.code === "UNAUTHORIZED") {
      router.push("/sign-up");
    }
  }, [data, error, router, origin]);

  return (
    <div className="w-full mt-24 flex justify-center">
      <div className="flex flex-col items-center gap-2">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-800" />
        <h3 className="font-semibold text-xl">Configurando tu cuenta...</h3>
        <p>Serás redirigido automáticamente.</p>
      </div>
    </div>
  );
};

const Page = () => (
  <Suspense>
    <AuthCallback />
  </Suspense>
);

export default Page;
