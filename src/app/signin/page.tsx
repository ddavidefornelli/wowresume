import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignInClient } from "./client";

export const metadata: Metadata = {
  title: "Sign in — wowresume",
  description: "Sign in to build your resume and apply to jobs.",
  robots: { index: false },
};

export default function SignInPage() {
  return (
    <div className="flex min-h-svh flex-col bg-[#000000] px-4 text-[#ededed]">
      <header className="mx-auto flex h-16 w-full max-w-md items-center">
        <Link href="/" className="flex items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={28} height={28} />
          <span className="font-dot text-[22px] lowercase tracking-normal">wowresume</span>
        </Link>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 pb-24 pt-12 sm:pt-20">
        <Suspense fallback={null}>
          <SignInClient />
        </Suspense>
        <p className="mt-8 text-xs text-[#555]">
          Free. We only keep your email, and never share your data.{" "}
          <Link href="/privacy" className="underline underline-offset-4 hover:text-[#a3a3a3]">
            Privacy policy
          </Link>
        </p>
      </main>
    </div>
  );
}
