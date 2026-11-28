import type { Metadata } from "next";
import { BuilderClient } from "./client";

export const metadata: Metadata = {
  title: "Build your resume — wowresume",
  description: "Fill in a few boxes, type your GitHub username, and get a clean LaTeX resume in Jake's template.",
};

export default function ResumePage() {
  return <BuilderClient />;
}
