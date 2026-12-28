import { redirect } from "next/navigation";

// The old vendor application form was replaced by registration on the partner page.
export default function VendorApplyMovedPage() {
  redirect("/partner-network");
}
