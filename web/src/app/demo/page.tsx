import { notFound } from "next/navigation";
import { DemoAccountPicker } from "@/components/DemoAccounts";
import { demoAccountsEnabled } from "@/lib/demo-accounts";

export default function DemoAccountsPage() {
  if (!demoAccountsEnabled()) notFound();
  return <DemoAccountPicker/>;
}
export const dynamic = "force-dynamic";
