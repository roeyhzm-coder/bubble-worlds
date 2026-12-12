import { useCallback, useMemo } from "react";
import { PALETTE, newId } from "../lib/defaults";
import { syncDeletedIds, syncTriangleTypes, upsertBubble, upsertColorRoles, upsertSetting } from "../lib/supabase";
import {
  DEFAULT_TRIANGLE_TYPES,
  clearTrianglePatch,
  deleteFallbackType,
  distinctTypeColor,
  habitCadencePatch,
  mergeTriangleTypeLists,
  trianglePatch,
  uniqueTypeName,
} from "../lib/triangles";
import type { Bubble, BubbleStatus, ColorRoles, PageLabels, TriangleType } from "../types";
import type { Store } from "./store";

export interface AppearanceState {
  setPageLabels: (labels: Partial<PageLabels>) => void;
  applyStatusColor: (status: BubbleStatus, color: string) => void;
  setTriangleType: (id: string, triangleId: string | null) => void;
  addTriangleType: () => string;
  updateTriangleType: (id: string, patch: Partial<TriangleType>) => void;
  deleteTriangleType: (id: string) => void;
  moveTriangleType: (id: string, direction: -1 | 1) => void;
}

/** Tab labels, status colors and triangle types (plus assigning a type to an item). */
export function useAppearanceState(
  store: Store,
  updateBubble: (id: string, patch: Partial<Bubble>) => void,
): AppearanceState {
  const { snapshotRef, mutate } = store;

  const setPageLabels = useCallback(
    (labels: Partial<PageLabels>) => {
      mutate((prev) => {
        const pageLabels = { ...prev.pageLabels, ...labels };
        void upsertSetting("page_labels", pageLabels);
        return { ...prev, pageLabels };
      });
    },
    [mutate],
  );

  const applyStatusColor = useCallback(
    (status: BubbleStatus, color: string) => {
      mutate((prev) => {
        const colorRoles: ColorRoles = { ...prev.colorRoles, [status]: color };
        const bubbles = prev.bubbles.map((b) => (b.status === status ? { ...b, color } : b));
        void upsertColorRoles(colorRoles);
        for (const b of bubbles.filter((item) => item.status === status)) void upsertBubble(b);
        return { ...prev, colorRoles, bubbles };
      });
    },
    [mutate],
  );

  /**
   * Read-merge-write of the type list (never a blind overwrite), then folds back types another
   * device added meanwhile, so both devices converge on one deduplicated list.
   */
  const persistTriangles = useCallback(
    (triangleTypes: TriangleType[], deletedIds: string[]) => {
      void syncTriangleTypes(triangleTypes, deletedIds).then(({ merged }) => {
        if (!merged) return;
        const current = snapshotRef.current;
        const next = mergeTriangleTypeLists(current.triangleTypes, merged, current.deletedIds, "local");
        if (JSON.stringify(next) !== JSON.stringify(current.triangleTypes)) {
          mutate((prev) => ({ ...prev, triangleTypes: mergeTriangleTypeLists(prev.triangleTypes, merged, prev.deletedIds, "local") }));
        }
      });
    },
    [mutate, snapshotRef],
  );

  const setTriangleType = useCallback(
    (id: string, triangleId: string | null) => {
      if (!triangleId) {
        updateBubble(id, clearTrianglePatch(snapshotRef.current.colorRoles.default));
        return;
      }
      const type = snapshotRef.current.triangleTypes.find((item) => item.id === triangleId);
      const bubble = snapshotRef.current.bubbles.find((item) => item.id === id);
      if (!type || !bubble) return;
      // Same bubble id (it just moves group); a weekly / monthly type also sets the matching quota.
      updateBubble(id, { ...trianglePatch(type), ...habitCadencePatch(bubble, type) });
    },
    [snapshotRef, updateBubble],
  );

  const addTriangleType = useCallback(() => {
    const id = newId("tri");
    mutate((prev) => {
      const type: TriangleType = {
        id,
        name: uniqueTypeName(prev.triangleTypes),
        color: distinctTypeColor(prev.triangleTypes, PALETTE),
        template: "tracking",
        cadence: "daily",
        order_index: prev.triangleTypes.reduce((max, item) => Math.max(max, item.order_index + 1), 0),
        counter_migrated: true,
        recolor_migrated: true,
        updated_at: Date.now(),
      };
      const triangleTypes = [...prev.triangleTypes, type];
      persistTriangles(triangleTypes, prev.deletedIds);
      return { ...prev, triangleTypes };
    });
    return id;
  }, [mutate, persistTriangles]);

  const updateTriangleType = useCallback(
    (id: string, patch: Partial<TriangleType>) => {
      mutate((prev) => {
        // Manual template / color picks are final: the legacy auto-upgrades must not undo them.
        const triangleTypes = prev.triangleTypes.map((item) =>
          item.id === id
            ? {
                ...item,
                ...patch,
                ...(patch.template ? { counter_migrated: true } : {}),
                ...(patch.color ? { recolor_migrated: true } : {}),
                updated_at: Date.now(),
              }
            : item,
        );
        const nextType = triangleTypes.find((item) => item.id === id);
        persistTriangles(triangleTypes, prev.deletedIds);
        // Only template / color reach the items (status, tracking flag, color); a rename or a
        // cadence change leaves every item and its quota exactly as it is.
        if (!nextType || (patch.template === undefined && patch.color === undefined)) return { ...prev, triangleTypes };
        const bubbles = prev.bubbles.map((bubble) =>
          bubble.triangle_id === id ? { ...bubble, ...trianglePatch(nextType), notes: bubble.notes } : bubble,
        );
        for (const bubble of bubbles.filter((item) => item.triangle_id === id)) void upsertBubble(bubble);
        return { ...prev, triangleTypes, bubbles };
      });
    },
    [mutate, persistTriangles],
  );

  const deleteTriangleType = useCallback(
    (id: string) => {
      mutate((prev) => {
        if (prev.triangleTypes.length <= 1 || !prev.triangleTypes.some((item) => item.id === id)) return prev;
        const remaining = prev.triangleTypes.filter((item) => item.id !== id);
        const now = Date.now();
        const triangleTypes = remaining.map((item, index) =>
          item.order_index === index ? item : { ...item, order_index: index, updated_at: now },
        );
        const fallback = deleteFallbackType(triangleTypes) ?? DEFAULT_TRIANGLE_TYPES[0];
        const bubbles = prev.bubbles.map((bubble) =>
          bubble.triangle_id === id ? { ...bubble, ...trianglePatch(fallback) } : bubble,
        );
        // Tombstone: no device (or later sync) can bring the deleted type back.
        const deletedIds = [...new Set([...(prev.deletedIds ?? []), id])];
        void syncDeletedIds([id]);
        persistTriangles(triangleTypes, deletedIds);
        for (const bubble of bubbles.filter((item, index) => item.triangle_id === fallback.id && prev.bubbles[index]?.triangle_id === id)) {
          void upsertBubble(bubble);
        }
        return { ...prev, triangleTypes, bubbles, deletedIds };
      });
    },
    [mutate, persistTriangles],
  );

  const moveTriangleType = useCallback(
    (id: string, direction: -1 | 1) => {
      mutate((prev) => {
        const list = [...prev.triangleTypes].sort((a, b) => a.order_index - b.order_index);
        const index = list.findIndex((item) => item.id === id);
        const swap = index + direction;
        if (index < 0 || swap < 0 || swap >= list.length) return prev;
        const current = list[index];
        const other = list[swap];
        if (!current || !other) return prev;
        list[index] = other;
        list[swap] = current;
        const now = Date.now();
        const triangleTypes = list.map((item, order_index) =>
          item.order_index === order_index ? item : { ...item, order_index, updated_at: now },
        );
        persistTriangles(triangleTypes, prev.deletedIds);
        return { ...prev, triangleTypes };
      });
    },
    [mutate, persistTriangles],
  );

  return useMemo(
    () => ({
      setPageLabels,
      applyStatusColor,
      setTriangleType,
      addTriangleType,
      updateTriangleType,
      deleteTriangleType,
      moveTriangleType,
    }),
    [
      addTriangleType,
      applyStatusColor,
      deleteTriangleType,
      moveTriangleType,
      setPageLabels,
      setTriangleType,
      updateTriangleType,
    ],
  );
}
