import { asWatchUser, readJson } from "@/lib/poobah/api";
import { updateItem } from "@/lib/poobah/store";
import { PoobahError } from "@/lib/poobah/validate";
import { assertMayUseClient, clientOfItem } from "@/lib/poobah/viewer";

/** Change an open item's text, owner, due date, or done state. Nothing is deleted. */
export async function PATCH(request: Request, context: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await context.params;
  return asWatchUser(async (admin, actor, viewer) => {
    const id = Number(itemId);
    if (!Number.isInteger(id) || id <= 0) throw new PoobahError("item_id must be a whole number.");
    assertMayUseClient(viewer, await clientOfItem(admin, id));
    return updateItem(admin, id, await readJson(request), actor);
  });
}
