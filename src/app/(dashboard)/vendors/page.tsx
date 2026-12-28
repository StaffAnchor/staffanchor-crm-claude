import { redirect } from "next/navigation";

// Partners now have their own page.
export default function Page() {
  redirect("/partners");
}
