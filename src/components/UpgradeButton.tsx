"use client";
import { ArrowRight } from "lucide-react";
import { Button } from "./ui/button";
import { trpc } from "@/app/_trpc/client";
import { useToast } from "./ui/use-toast";

const UpgradeButton = () => {
  const { toast } = useToast();
  const { mutate: createStripeSession, isLoading } = trpc.createStripeSession.useMutation({
    onSuccess: ({ url }) => {
      window.location.href = url ?? "/dashboard/billing";
    },
    onError: ({ message }) =>
      toast({ title: "No se abrió el pago", description: message, variant: "destructive" }),
  });
  return (
    <Button onClick={() => createStripeSession()} disabled={isLoading} className="w-full">
      Actualizar plan <ArrowRight className="h-5 w-5 ml-1.5" />
    </Button>
  );
};

export default UpgradeButton;
