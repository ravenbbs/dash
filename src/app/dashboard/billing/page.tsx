import { redirect } from "next/navigation";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { confirmCheckout, getUserSubscriptionPlan, isTestMode } from "@/lib/stripe";
import BillingForm from "@/components/BillingForm";

interface PageProps {
  searchParams: Promise<{ session_id?: string | string[] }>;
}

const Page = async ({ searchParams }: PageProps) => {
  const { getUser } = getKindeServerSession();
  const user = await getUser();
  if (!user?.id) redirect("/auth-callback?origin=dashboard/billing");

  const { session_id: session } = await searchParams;
  const confirmed = typeof session === "string" ? await confirmCheckout(session, user.id) : undefined;
  const subscriptionPlan = await getUserSubscriptionPlan();

  return (
    <BillingForm
      subscriptionPlan={subscriptionPlan}
      isTestMode={isTestMode()}
      payment={confirmed === undefined ? undefined : confirmed ? "ok" : "failed"}
    />
  );
};

export default Page;
