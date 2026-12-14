import { asWatchUser, readJson, watchIdParam } from "@/lib/poobah/api";
import { addLogEntry } from "@/lib/poobah/store";
import { assertMayUseClient, clientOfWatch } from "@/lib/poobah/viewer";

/** Add a dated entry to a client's running log. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return asWatchUser(async (admin, actor, viewer) => {
    const watchId = watchIdParam(id);
    assertMayUseClient(viewer, await clientOfWatch(admin, watchId));
    const body = await readJson(request);
    return addLogEntry(admin, watchId, { date: body.date, text: body.text, source: body.source }, actor);
  }, 201);
}
