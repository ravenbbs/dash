"use client";
import type { getUserSubscriptionPlan } from "@/lib/stripe";
import TestModeNote from "./TestModeNote";
import { useToast } from "./ui/use-toast";
import { trpc } from "@/app/_trpc/client";
import MaxWidthWrapper from "./MaxWidthWrapper";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { Button } from "./ui/button";
import { Loader2 } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";

interface BillingFormProps {
  subscriptionPlan: Awaited<ReturnType<typeof getUserSubscriptionPlan>>;
  isTestMode: boolean;
  payment?: "ok" | "failed";
}

const BillingForm = ({ subscriptionPlan, isTestMode, payment }: BillingFormProps) => {
  const { toast } = useToast();

  const { mutate: createStripeSession, isLoading } =
    trpc.createStripeSession.useMutation({
      onSuccess: ({ url }) => {
        if (url) window.location.href = url;
        if (!url) {
          toast({
            title: "Ocurrió un problema",
            description: "Por favor intenta en otro momento...",
            variant: "destructive",
          });
        }
      },
      onError: ({ message }) =>
        toast({ title: "No se abrió el pago", description: message, variant: "destructive" }),
    });

  return (
    <MaxWidthWrapper className="max-w-5xl">
      {payment ? (
        <p
          role="status"
          className={cn("mt-12 rounded-lg border bg-white p-4 text-sm", payment === "ok" ? "border-green-600" : "border-amber-500")}
        >
          {payment === "ok"
            ? "Pago recibido. Ya tienes el plan Premium."
            : "Todavía no vemos tu pago. Si lo completaste, recarga la página en un minuto."}
        </p>
      ) : null}
      <form
        className="mt-12"
        onSubmit={(e) => {
          e.preventDefault();
          createStripeSession();
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>Plan de suscripción</CardTitle>
            <CardDescription>
              Actualmente tienes el plan{" "}
              <strong>
                {subscriptionPlan.name === 'Premium' ?
                'Premium' :
                'Gratuito'
                }</strong>
            </CardDescription>
          </CardHeader>
          <CardFooter className="flex flex-col items-start space-y-2 md:flex-row md:justify-between md:space-x-0">
            <Button type="submit" disabled={isLoading}>
              {isLoading ? (
                <Loader2 className="animate-spin h-6 w-6 mr-4" />
              ) : null}
              {subscriptionPlan.isSubscribed
                ? "Administrar suscripción"
                : "Actualizar a Premium"}
            </Button>
            {subscriptionPlan.isSubscribed ? (
              <p className="rounded-full text-xs font-medium">
                {subscriptionPlan.isCanceled
                  ? "Tu plan se cancelará el "
                  : "Tu plan se renovará el "}
                {format(subscriptionPlan.stripeCurrentPeriodEnd!, "dd.MM.yyyy")}
              </p>
            ) : null}
          </CardFooter>
        </Card>
        {isTestMode ? <TestModeNote className="mt-4" /> : null}
      </form>
    </MaxWidthWrapper>
  );
};

export default BillingForm;
