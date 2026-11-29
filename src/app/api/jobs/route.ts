import { z } from "zod";
import { ProfileSchema } from "@/lib/jobs/match";
import { browseJobs, filtersFrom, placeFromHeaders } from "@/lib/jobs/queries";

/**
 * POST: filtered jobs, ranked for the profile in the body when there is one.
 * The profile is built in the browser from their resume and onboarding answers. It's used for
 * this answer only: never stored or logged. It travels in the body, never in the URL.
 */

const Body = z.object({
  query: z.string().max(1000).default(""),
  profile: ProfileSchema.nullable().default(null),
  /** Where they said they are on this page, overriding the resume and the IP guess. */
  place: z.string().max(120).default(""),
});

export async function POST(request: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await request.json());
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const filters = filtersFrom(new URLSearchParams(body.query));
  const guess = placeFromHeaders(request.headers);
  const place = body.place.trim() || body.profile?.place || guess;
  const result = await browseJobs(filters, body.profile, place);
  return Response.json({ ...result, place, guess }, { headers: { "cache-control": "private, no-store" } });
}
