import { asAdmin, asWatchUser, readJson } from "@/lib/poobah/api";
import { addWatch, listWatches } from "@/lib/poobah/store";
import { PoobahError } from "@/lib/poobah/validate";
import { assertMayUseClient } from "@/lib/poobah/viewer";

/** Client Watch: every notebook (admins). */
export async function GET() {
  return asAdmin((admin) => listWatches(admin));
}

/**
 * Start a client's notebook. Admins can name any client, or someone who isn't a
 * client yet (allowUnlinked). Anyone else gives one of their own clients by id.
 */
export async function POST(request: Request) {
  return asWatchUser(async (admin, actor, viewer) => {
    const body = await readJson(request);
    if (!viewer.isAdmin) {
      const id = Number(body.client);
      if (!Number.isInteger(id) || id <= 0) throw new PoobahError("Say which client by its id.");
      assertMayUseClient(viewer, id);
      return addWatch(admin, { client: id, status: body.status, basics: body.basics, allowUnlinked: false }, actor);
    }
    return addWatch(
      admin,
      { client: body.client, status: body.status, basics: body.basics, allowUnlinked: body.allowUnlinked === true },
      actor,
    );
  }, 201);
}
