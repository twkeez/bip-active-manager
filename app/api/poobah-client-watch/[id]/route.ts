import { asWatchUser, readJson, watchIdParam } from "@/lib/poobah/api";
import { getWatch, setBasics, setStatus } from "@/lib/poobah/store";
import { PoobahError } from "@/lib/poobah/validate";
import { assertMayUseClient, clientOfWatch } from "@/lib/poobah/viewer";

type Context = { params: Promise<{ id: string }> };

/** One client's notebook, everything in it. Admins, or the client's own strategist. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return asWatchUser(async (admin, _actor, viewer) => {
    const watchId = watchIdParam(id);
    assertMayUseClient(viewer, await clientOfWatch(admin, watchId));
    return getWatch(admin, watchId);
  });
}

/** A new status (the old one stays as history), or new account basics. */
export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  return asWatchUser(async (admin, actor, viewer) => {
    const watchId = watchIdParam(id);
    assertMayUseClient(viewer, await clientOfWatch(admin, watchId));
    const body = await readJson(request);
    if ("status" in body) return setStatus(admin, watchId, body.status, actor);
    if ("basics" in body) return setBasics(admin, watchId, body.basics, actor);
    throw new PoobahError("Send status or basics.");
  });
}
