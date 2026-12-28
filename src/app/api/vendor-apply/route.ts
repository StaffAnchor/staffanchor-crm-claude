import { NextResponse } from "next/server";

// The old public vendor form was replaced by registration on the partner page, where the email is verified and a role is chosen.
export async function POST() {
  return NextResponse.json({ error: "This form has moved. Please register at vendors.staffanchor.com." }, { status: 410 });
}
