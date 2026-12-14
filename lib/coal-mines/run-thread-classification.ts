import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyThreads, type ThreadToClassify } from "@/lib/coal-mines/classify-threads";
import { fetchLatestThreadMessages } from "@/lib/basecamp/thread-latest";
import { listBasecampProjectIgnores } from "@/lib/clients/basecamp-project-ignores";
import {
  isInternalThread,
  verdictIsCurrent,
  type ThreadRow,
} from "@/lib/coal-mines/basecamp-threads";

/**
 * Reads the last message of every candidate thread and records whether it
 * leaves something outstanding.
 *
 * Lives here rather than in a route because two callers need it and must not
 * drift: the button an admin presses, and the scheduled job. The only
 * difference between them is how the caller was authenticated.
 */

/**
 * Threads judged per run, newest first. Before 2026-10-27 every pending thread
 * went into one request: ~600 of them by October, whose answers overflowed the
 * output limit, so nothing was saved and the same ~150k-token request was
 * re-sent every 30 minutes (most of the month's AI bill). Hence the batches
 * below; anything past the last batch waits for the next run.
 */
export const MAX_THREADS_PER_RUN = 40;
/** Batches per run. The morning run reads a whole day of changes (up to 120 threads). */
export const MAX_BATCHES_PER_RUN = 3;
/** A thread quiet for longer than this is not news; it isn't classified. */
export const MAX_THREAD_AGE_DAYS = 21;

export type ClassificationRun = {
  considered: number;
  classified: number;
  fullMessagesFetched: number;
  waitingOnUs: number;
  waitingOnThem: number;
  escalated: number;
  message?: string;
};

type Row = ThreadRow & {
  basecamp_recording_id: number;
  basecamp_project_id: string | null;
  thread_excerpt: string | null;
};

export async function runThreadClassification(
  admin: SupabaseClient,
  now: Date = new Date(),
): Promise<ClassificationRun> {
  // Every thread, in pages (see load-threads.ts).
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("basecamp_communication_events")
        .select(
          "basecamp_recording_id, basecamp_project_id, basecamp_project_name, client_id, thread_title, thread_url, thread_excerpt, occurred_at, is_internal, reply_need, reply_need_reason, reply_need_escalated, classified_excerpt, id",
        )
        // One row per thread. Replies are stored as "comment" rows beside it.
        .eq("kind", "message")
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    "Basecamp threads",
  );

  const { data: clients } = await admin.from("clients").select("id, account_name");
  // Projects marked "not a client" on the wiring screen are never work, so
  // there is nothing to spend a classification call on.
  const ignoredProjectIds = new Set(
    (await listBasecampProjectIgnores(admin).catch(() => [])).map(
      (row) => row.basecamp_project_id,
    ),
  );
  const names = new Map<number, string>(
    (clients ?? []).map((c) => [c.id as number, c.account_name as string]),
  );

  const daysSince = (iso: string) =>
    Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);

  /**
   * Every thread whose last message has changed since it was read.
   *
   * This used to skip anything newer than three days, which suited a report
   * read once a morning: by the time it mattered, the thread was old enough.
   * The Basecamp watch runs every two hours, and a client question that cannot
   * be seen for three days makes that pointless — so a new message is read on
   * the next pass. It costs one short classification per changed thread, and
   * roughly ten threads change on a working day.
   */
  const allPending = (rows ?? []).filter(
    (r) =>
      !isInternalThread(r.thread_title) &&
      !ignoredProjectIds.has(r.basecamp_project_id ?? "") &&
      (r.thread_excerpt ?? "").trim().length > 0 &&
      daysSince(r.occurred_at) <= MAX_THREAD_AGE_DAYS &&
      !verdictIsCurrent(r),
  );

  const empty: ClassificationRun = {
    considered: 0,
    classified: 0,
    fullMessagesFetched: 0,
    waitingOnUs: 0,
    waitingOnThem: 0,
    escalated: 0,
    message: "Everything already read.",
  };
  if (allPending.length === 0) return empty;
  // rows are newest first, so this keeps the most recent. Since Dec 14, 2026
  // the watch runs once each morning rather than every 30 minutes, so one run
  // takes up to MAX_BATCHES_PER_RUN batches, each its own request (one request
  // per batch keeps every answer inside the output limit).
  const pending = allPending.slice(0, MAX_THREADS_PER_RUN * MAX_BATCHES_PER_RUN);
  const classifiedAt = now.toISOString();
  const candidates: ThreadToClassify[] = [];
  const verdicts: Awaited<ReturnType<typeof classifyThreads>> = [];
  let written = 0;
  let fullMessagesFetched = 0;

  for (let start = 0; start < pending.length; start += MAX_THREADS_PER_RUN) {
    const batch = pending.slice(start, start + MAX_THREADS_PER_RUN);
    // Basecamp's topics feed truncates its excerpt at 100 characters, so pull the
    // real last message for the handful about to be judged. A thread that cannot
    // be read falls back to the excerpt — a fragment beats refusing to classify.
    const latest = await fetchLatestThreadMessages(
      batch
        .filter((r) => r.basecamp_project_id)
        .map((r) => ({
          key: r.basecamp_recording_id,
          projectId: r.basecamp_project_id as string,
          messageId: r.basecamp_recording_id,
        })),
    );

    const batchCandidates: ThreadToClassify[] = batch.map((r) => ({
      recordingId: r.basecamp_recording_id,
      // Same fallback the canary uses. The classifier reads this as context, so
      // a project with no client record must still arrive with a real name.
      clientName:
        (r.client_id != null ? names.get(r.client_id) : null) ??
        r.basecamp_project_name?.trim() ??
        `Basecamp project ${r.basecamp_project_id}`,
      title: r.thread_title?.trim() || "(untitled thread)",
      excerpt: (latest.get(r.basecamp_recording_id)?.content ?? r.thread_excerpt ?? "").slice(0, 4000),
      weSpokeLast: r.is_internal === true,
      lastAuthor: latest.get(r.basecamp_recording_id)?.authorName ?? null,
      daysSince: daysSince(r.occurred_at),
    }));

    const batchVerdicts = await classifyThreads(batchCandidates);
    candidates.push(...batchCandidates);
    verdicts.push(...batchVerdicts);
    fullMessagesFetched += latest.size;

    // Keyed on thread_excerpt — the column the sync updates when a thread moves
    // on. Storing the text we judged on would never compare equal once messages
    // exceed the truncation limit, and every thread would look permanently unread.
    const staleKeyById = new Map(
      batch.map((r) => [r.basecamp_recording_id, r.thread_excerpt ?? null]),
    );

    for (const v of batchVerdicts) {
      const { error: updateError } = await admin
        .from("basecamp_communication_events")
        .update({
          reply_need: v.replyNeed,
          reply_need_reason: v.reason,
          reply_need_escalated: v.escalated,
          classified_excerpt: staleKeyById.get(v.recordingId) ?? null,
          classified_at: classifiedAt,
        })
        .eq("basecamp_recording_id", v.recordingId)
        .eq("kind", "message");
      if (!updateError) written += 1;
    }
  }

  // "needs_reply" means opposite things depending on who spoke last, so it is
  // reported split rather than as one misleading total.
  const spokeLastById = new Map(candidates.map((c) => [c.recordingId, c.weSpokeLast]));
  const needsReply = verdicts.filter((v) => v.replyNeed === "needs_reply");

  return {
    considered: candidates.length,
    classified: written,
    fullMessagesFetched,
    waitingOnUs: needsReply.filter((v) => spokeLastById.get(v.recordingId) === false).length,
    waitingOnThem: needsReply.filter((v) => spokeLastById.get(v.recordingId) === true).length,
    escalated: verdicts.filter((v) => v.escalated).length,
    ...(allPending.length > pending.length
      ? { message: `${allPending.length - pending.length} more threads wait for the next run.` }
      : {}),
  };
}
