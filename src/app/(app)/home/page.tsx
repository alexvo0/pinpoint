import { redirect } from "next/navigation";

/** Setting up Home was a page of its own; now it happens on Home itself. */
export default function HomeSetupPage() {
  redirect("/?edit=1");
}
