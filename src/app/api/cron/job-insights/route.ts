import { revalidateTag } from "next/cache";
import { adminClient } from "@/lib/jobs/db";
import { analyzePending } from "@/lib/jobs/insights";

/**
 * GET: reads the full description of open jobs that haven't been analyzed yet (see
 * src/lib/jobs/insights.ts), for as long as this function may run. Safe to call repeatedly:
 * each call picks up where the last stopped. Vercel Cron calls it on the schedule in vercel.json.
 * Backfill by hand with: curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/job-insights
 */

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.OPENROUTER_API_KEY) return Response.json({ error: "OPENROUTER_API_KEY is not set." }, { status: 503 });

  const db = adminClient();
  if (!db) return Response.json({ error: "Supabase is not configured." }, { status: 503 });

  try {
    const run = await analyzePending(db);
    if (run.analyzed) revalidateTag("jobs", "max");
    if (run.errors.length) console.error("job insights:", JSON.stringify(run.errors));
    return Response.json(run);
  } catch (e) {
    console.error("job insights:", e);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
