"use client";

import dynamic from "next/dynamic";

// The dashboard reads the resume and plan saved in this browser's localStorage, so it only renders in the browser.
export const DashboardClient = dynamic(() => import("./dashboard").then((m) => m.Dashboard), {
  ssr: false,
  loading: () => <div className="h-[520px]" />,
});
