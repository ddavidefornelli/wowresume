"use client";

import dynamic from "next/dynamic";

// The builder restores the saved resume from localStorage on its first render, so it only renders in the browser.
export const BuilderClient = dynamic(() => import("./builder").then((m) => m.Builder), {
  ssr: false,
  loading: () => <div className="flex-1" />,
});
