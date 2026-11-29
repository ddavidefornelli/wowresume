import type { Metadata } from "next";
import { Doto, Geist, Space_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { PostHogIdentify } from "./posthog-identify";
import { GoogleOneTap } from "./google-one-tap";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Nothing-style type: a dot-matrix display face and a mechanical mono for labels.
const doto = Doto({
  variable: "--font-doto",
  subsets: ["latin"],
  axes: ["ROND"],
});

const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
});

export const metadata: Metadata = {
  title: "wowresume — we do the work, you get the job",
  description: "We turn your projects and experience into a resume made for the exact job you want. You just hit apply.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${doto.variable} ${spaceMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        {children}
        <Analytics />
        <PostHogIdentify />
        <GoogleOneTap />
      </body>
    </html>
  );
}
