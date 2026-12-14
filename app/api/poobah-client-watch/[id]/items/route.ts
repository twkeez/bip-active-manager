import { asWatchUser, readJson, watchIdParam } from "@/lib/poobah/api";
import { addItem } from "@/lib/poobah/store";
import { assertMayUseClient, clientOfWatch } from "@/lib/poobah/viewer";

/** Add an open item to a client's notebook. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return asWatchUser(async (admin, actor, viewer) => {
    const watchId = watchIdParam(id);
    assertMayUseClient(viewer, await clientOfWatch(admin, watchId));
    const body = await readJson(request);
    return addItem(admin, watchId, { text: body.text, owner: body.owner, due_date: body.due_date }, actor);
  }, 201);
}
