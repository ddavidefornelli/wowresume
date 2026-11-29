import { revalidateTag } from "next/cache";
import { adminClient } from "@/lib/jobs/db";
import { syncAllJobs } from "@/lib/jobs/sync";

/**
 * GET: refreshes job listings from every source (see src/lib/jobs/sync.ts).
 * Vercel Cron calls this on the schedule in vercel.json and sends `Authorization: Bearer $CRON_SECRET`.
 * Run it by hand with: curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/jobs
 */

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = adminClient();
  if (!db) return Response.json({ error: "Supabase is not configured." }, { status: 503 });

  try {
    const results = await syncAllJobs(db);
    revalidateTag("jobs", "max");
    const failed = results.filter((r) => r.error);
    if (failed.length) console.error("jobs sync:", JSON.stringify(failed));
    return Response.json({
      fetched: results.reduce((n, r) => n + r.fetched, 0),
      failed: failed.length,
      results,
    });
  } catch (e) {
    console.error("jobs sync:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Sync failed." }, { status: 500 });
  }
}
