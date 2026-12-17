import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stampSnapshot } from "../lib/forceStamp";
import { assessPush, isFreshSnapshot, type PushSafetyReport } from "../lib/pushSafety";
import { markRepairDone, repairDone, repairStrayListItems } from "../lib/repair";
import {
  adoptRemoteHierarchy,
  backupLocal,
  downloadBackup,
  mergeSnapshots,
  needsHierarchyAdoption,
  restoreSnapshot,
  saveLocal,
} from "../lib/storage";
import {
  fetchRemoteSnapshot,
  forcePushSnapshotToCloud,
  isCloudEnabled,
  markCloudPulled,
  pushSnapshotToCloud,
  subscribeRealtime,
  syncDeletedIds,
  type PushResult,
} from "../lib/supabase";
import type { AppSnapshot } from "../types";
import type { Store } from "./store";

/** Realtime echoes of a force push are ignored for this long (ms). */
const FORCE_PUSH_QUIET_MS = 5000;
/** Startup pull retries: 5s, 10s, 20s… up to a minute (and at once when the network returns). */
const PULL_RETRY_MS = 5000;
const PULL_RETRY_MAX_MS = 60_000;

const PULL_FAILED = "לא הצלחנו לקרוא את הענן, ולכן לא נכתב אליו דבר";

function failedPush(snapshot: AppSnapshot, error: unknown): PushResult {
  return {
    ok: false,
    categories: snapshot.categories.length,
    bubbles: snapshot.bubbles.length,
    errors: [error instanceof Error ? error.message : String(error)],
  };
}

export type PushCheck = { ok: true; report: PushSafetyReport } | { ok: false; error: string };

export interface CloudSync {
  cloud: boolean;
  syncing: boolean;
  lastPush: PushResult | null;
  /** Read-only comparison of this device with the live cloud; run before any manual push. */
  checkPush: () => Promise<PushCheck>;
  /** Pulls, merges, then pushes the merged data. Items only the cloud has are always kept. */
  pushToCloud: () => Promise<PushResult>;
  /** Overwrites the cloud with this device's local state: no merge. */
  forcePushLocalToCloud: () => Promise<PushResult>;
  exportBackup: () => void;
  /** Brings a backup back into this device and the cloud; newer items are kept. */
  restoreBackup: (backup: AppSnapshot) => Promise<PushResult>;
}

/** Local persistence, startup cloud merge, realtime updates and manual push/backup. */
export function useCloudSync(store: Store): CloudSync {
  const { snapshot, snapshotRef, setSnapshot, ignoreRemoteUntil, applyingRemote, commit } = store;
  const [syncing, setSyncing] = useState(false);
  const [lastPush, setLastPush] = useState<PushResult | null>(null);
  const alive = useRef(true);
  /** True once the cloud was read and merged in this session. */
  const pulled = useRef(false);
  const syncRef = useRef<Promise<PushResult> | null>(null);

  /**
   * The only regular path to the cloud: pull → merge → push. A failed pull writes nothing, and a
   * new or cleared device only pulls.
   */
  const syncNow = useCallback((): Promise<PushResult> => {
    if (syncRef.current) return syncRef.current;
    setSyncing(true);
    const run = (async (): Promise<PushResult> => {
      const remote = await fetchRemoteSnapshot();
      if (!remote || !alive.current) return failedPush(snapshotRef.current, PULL_FAILED);
      const local = snapshotRef.current;
      const fresh = isFreshSnapshot(local);
      // An empty device must never replace a good on-device backup.
      if (!fresh) backupLocal(local);
      // A cloud reorganization (new hierarchy_epoch) is adopted once: cloud structure wins.
      const combined = needsHierarchyAdoption(local, remote)
        ? adoptRemoteHierarchy(local, remote)
        : mergeSnapshots(local, remote, fresh ? "remote" : "local");
      // Runs again on the cloud-merged data: the push below writes the rescue to Supabase.
      const repairing = !repairDone();
      const merged = repairing ? repairStrayListItems(combined).snapshot : combined;
      applyingRemote.current = true;
      snapshotRef.current = merged;
      setSnapshot(merged);
      saveLocal(merged);
      queueMicrotask(() => {
        applyingRemote.current = false;
      });
      pulled.current = true;
      markCloudPulled();
      if (fresh) {
        return { ok: true, categories: merged.categories.length, bubbles: merged.bubbles.length, errors: [] };
      }
      const result = await pushSnapshotToCloud(merged);
      if (repairing && result.ok) markRepairDone();
      setLastPush(result);
      if (!result.ok) console.warn("cloud push failed", result.errors);
      return result;
    })()
      .catch((error: unknown): PushResult => {
        console.warn("cloud sync failed; keeping local data", error);
        return failedPush(snapshotRef.current, error);
      })
      .finally(() => {
        syncRef.current = null;
        setSyncing(false);
      });
    syncRef.current = run;
    return run;
  }, [applyingRemote, setSnapshot, snapshotRef]);

  const checkPush = useCallback(async (): Promise<PushCheck> => {
    try {
      const remote = await fetchRemoteSnapshot();
      if (!remote) return { ok: false, error: PULL_FAILED };
      return { ok: true, report: assessPush(snapshotRef.current, remote) };
    } catch (error) {
      console.warn("push check failed", error);
      return { ok: false, error: PULL_FAILED };
    }
  }, [snapshotRef]);

  const forcingRef = useRef<Promise<PushResult> | null>(null);

  const forcePushLocalToCloud = useCallback((): Promise<PushResult> => {
    if (forcingRef.current) return forcingRef.current;
    setSyncing(true);
    const run = (async (): Promise<PushResult> => {
      // Let a regular sync already in flight finish first so it can't land after the overwrite.
      await syncRef.current?.catch(() => null);
      const local = snapshotRef.current;
      backupLocal(local);
      const stamped = stampSnapshot(local, Date.now());
      commit(stamped, FORCE_PUSH_QUIET_MS);
      try {
        return await forcePushSnapshotToCloud(stamped);
      } catch (error) {
        return failedPush(stamped, error);
      }
    })()
      .then((result) => {
        ignoreRemoteUntil.current = Date.now() + FORCE_PUSH_QUIET_MS;
        setLastPush(result);
        if (!result.ok) console.warn("force push failed", result.errors);
        return result;
      })
      .finally(() => {
        forcingRef.current = null;
        setSyncing(false);
      });
    forcingRef.current = run;
    return run;
  }, [commit, ignoreRemoteUntil, snapshotRef]);

  const exportBackup = useCallback(() => {
    backupLocal(snapshotRef.current);
    downloadBackup(snapshotRef.current);
  }, [snapshotRef]);

  const restoreBackup = useCallback(
    async (backup: AppSnapshot): Promise<PushResult> => {
      // Merge with the live cloud first, so the restore never works against a stale device copy.
      if (!pulled.current) {
        const synced = await syncNow();
        if (!pulled.current) return synced;
      } else await syncRef.current?.catch(() => null);
      const current = snapshotRef.current;
      backupLocal(current);
      const { next, revived } = restoreSnapshot(current, stampSnapshot(backup, Date.now()));
      commit(next, FORCE_PUSH_QUIET_MS);
      // Revived ids leave the shared tombstone list before the push, which only ever adds to it.
      const tombstones = await syncDeletedIds(next.deletedIds, revived);
      if (tombstones) return failedPush(next, tombstones);
      return syncNow();
    },
    [commit, snapshotRef, syncNow],
  );

  useEffect(() => {
    saveLocal(snapshot);
  }, [snapshot]);

  // Every new tombstone (delete) or removed one (undo) is merged into the shared deleted_ids,
  // so other devices drop the item instead of syncing their stale copy back.
  const syncedTombstones = useRef(new Set(snapshot.deletedIds ?? []));
  useEffect(() => {
    const next = new Set(snapshot.deletedIds ?? []);
    const prev = syncedTombstones.current;
    const added = [...next].some((id) => !prev.has(id));
    const restored = [...prev].filter((id) => !next.has(id));
    if (!added && !restored.length) return;
    syncedTombstones.current = next;
    if (isCloudEnabled) void syncDeletedIds([...next], restored);
  }, [snapshot.deletedIds]);

  // Startup pull, retried until it succeeds: content writes stay closed until then.
  useEffect(() => {
    alive.current = true;
    let timer: number | null = null;
    let delay = PULL_RETRY_MS;
    const attempt = () => {
      if (timer) window.clearTimeout(timer);
      timer = null;
      if (!alive.current || pulled.current) return;
      void syncNow().then(() => {
        if (!alive.current || pulled.current) return;
        timer = window.setTimeout(attempt, delay);
        delay = Math.min(PULL_RETRY_MAX_MS, delay * 2);
      });
    };
    attempt();
    window.addEventListener("online", attempt);
    return () => {
      alive.current = false;
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("online", attempt);
    };
  }, [syncNow]);

  useEffect(
    () =>
      subscribeRealtime((remote) => {
        if (applyingRemote.current || Date.now() < ignoreRemoteUntil.current) return;
        applyingRemote.current = true;
        setSnapshot((local) => {
          try {
            return mergeSnapshots(local, remote, "remote");
          } catch (error) {
            console.warn("realtime merge failed; keeping local data", error);
            return local;
          }
        });
        queueMicrotask(() => {
          applyingRemote.current = false;
        });
      }),
    [applyingRemote, ignoreRemoteUntil, setSnapshot],
  );

  return useMemo(
    () => ({
      cloud: isCloudEnabled,
      syncing,
      lastPush,
      checkPush,
      pushToCloud: syncNow,
      forcePushLocalToCloud,
      exportBackup,
      restoreBackup,
    }),
    [checkPush, exportBackup, forcePushLocalToCloud, lastPush, restoreBackup, syncNow, syncing],
  );
}
