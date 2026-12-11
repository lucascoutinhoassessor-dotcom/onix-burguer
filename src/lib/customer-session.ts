import { NextResponse } from "next/server";
import { CUSTOMER_COOKIE, signCustomerSession } from "@/lib/security/tokens";

export async function withCustomerSession(response: NextResponse, customer: { id: string; phone: string }) {
  response.cookies.set(CUSTOMER_COOKIE, await signCustomerSession(customer), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/"
  });
  return response;
}
