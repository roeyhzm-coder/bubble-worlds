export const BW_TABLES = {
  categories: "bw_categories",
  bubbles: "bw_bubbles",
  settings: "bw_app_settings",
} as const;

export type BwTableName = (typeof BW_TABLES)[keyof typeof BW_TABLES];

export type BubbleStatus =
  | "active_tracking"
  | "focus"
  | "deep_thought"
  | "default";

export type StreakMode = "strict" | "flexible" | "cumulative";

export type WorldKind = "bubbles" | "list";

export type ToolTemplate = "tracking" | "action" | "thought" | "counter" | "multi_daily";

export interface TriangleType {
  id: string;
  name: string;
  color: string;
  template: ToolTemplate;
  order_index: number;
  /** Set once the legacy "tracking" → "counter" auto-upgrade ran, so a later manual choice sticks. */
  counter_migrated?: boolean;
  /** Set once the legacy sky-blue habit tracker was recolored royal blue (or a color was picked by hand). */
  recolor_migrated?: boolean;
  /** ms of the last edit (JSON only): the newer copy of a type wins a cross-device merge. */
  updated_at?: number;
}

export type SessionOutcome = "done" | "missed";

export type RoutineTime = "morning" | "noon" | "evening" | "general";

export interface ActionStep {
  id: string;
  title: string;
  done: boolean;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  position_x: number;
  position_y: number;
  order_index: number;
  created_at: string;
  container_type: WorldKind | null;
}

export interface Bubble {
  id: string;
  parent_bubble_id: string | null;
  category_id: string;
  title: string;
  notes: string;
  color: string;
  status: BubbleStatus;
  position_x: number;
  position_y: number;
  size_multiplier: number;
  created_at: string;
  is_tracking: boolean;
  target_days: number;
  weekly_frequency: number;
  tracking_history: string[];
  streak_mode: StreakMode;
  container_type: WorldKind | null;
  triangle_id: string | null;
  due_at: string | null;
  due_label: string;
  action_done: boolean;
  action_steps: ActionStep[];
  /** Manual "challenge finished" toggle (tracking + thought templates). */
  challenge_done?: boolean;
  /** Manual correction added to the counted check-in days. */
  done_offset?: number;
  /** Manual correction added to the computed streak. */
  streak_offset?: number;
  /** Saved to the successes vault and hidden from active lists (data kept). */
  archived?: boolean;
  /** Counter template: times the opportunity was taken. */
  session_count?: number;
  /** Counter template: goal for session_count. */
  session_target?: number;
  /** Counter template: total outings logged as taken (+1). */
  session_taken?: number;
  /** Counter template: total outings logged as missed (-1). */
  session_missed?: number;
  /** Counter template: most recent outings, oldest first (capped). */
  session_log?: SessionOutcome[];
  /** Tracking template: time-of-day routine slot (absent = "general"). */
  routine_time?: RoutineTime;
  /** Multi-daily template: default times per day for days without an override (absent/0 = 2). */
  daily_target?: number;
  /** Multi-daily template: YYYY-MM-DD → times done that day. */
  daily_counts?: Record<string, number>;
  /** Multi-daily template: YYYY-MM-DD → that day's own target, overriding daily_target. */
  daily_targets_by_date?: Record<string, number>;
  /** Manual position among siblings (absent = after ordered items, in creation order). */
  order_index?: number;
  /** Habit: expected completions per Sun–Sat week (1–7); null/absent = no weekly quota. */
  weekly_target?: number | null;
  /**
   * Habit: completions expected per calendar month (1–4); null/absent = not monthly. Mutually
   * exclusive with weekly_target (the cadence selector clears the other one).
   */
  monthly_target?: number | null;
  /**
   * Habit: done once every X days (2–365), measured from the last completion; null/absent = not
   * periodic. Mutually exclusive with weekly_target and monthly_target.
   */
  interval_days?: number | null;
  /** Habit: assigned topic name from the `habit_topics` catalog ("" / absent = none). */
  habit_topic?: string;
  /** Habit: why the user does it / its core benefit ("למה / התועלת"). */
  habit_why?: string;
  /** Habit: estimated minutes per session (null/absent = not set). */
  habit_duration_min?: number | null;
  /**
   * Local-only clock (ms) of the last change to any extras field. Synced inside the
   * bubble_extras entry so two devices merge per item instead of overwriting the blob.
   */
  extras_updated_at?: number;
  /**
   * Clock (ms) of the last change to any bw_bubbles column (title, notes, check-ins…). The table
   * has no such column, so it travels inside the bubble_extras entry.
   */
  row_updated_at?: number;
}

/** Fields synced through the `bubble_extras` setting rather than bw_bubbles columns. */
export const BUBBLE_EXTRA_KEYS = [
  "challenge_done",
  "done_offset",
  "streak_offset",
  "archived",
  "session_count",
  "session_target",
  "session_taken",
  "session_missed",
  "session_log",
  "routine_time",
  "daily_target",
  "daily_counts",
  "daily_targets_by_date",
  "order_index",
  "weekly_target",
  "monthly_target",
  "interval_days",
  "habit_topic",
  "habit_why",
  "habit_duration_min",
] as const;

/** Item fields synced via the `bubble_extras` setting instead of bw_bubbles columns. */
export type BubbleExtras = Pick<Bubble, (typeof BUBBLE_EXTRA_KEYS)[number]>;

/** One bubble_extras entry on the wire: the fields plus when they last changed. */
export type BubbleExtrasEntry = BubbleExtras & { updated_at?: number; row_updated_at?: number };

export type ColorRoles = Record<BubbleStatus, string>;

export interface PageLabels {
  map: string;
  hub: string;
  daily: string;
  successes: string;
  /** Kept for the triangle studio dialog title (the studio left the tab bar). */
  studio: string;
  /** 5th tab: "🎯 הדבר האחד". */
  oneThing: string;
}

export type SuccessSource = "bubble" | "daily" | "manual";

export interface Success {
  id: string;
  title: string;
  notes: string;
  source_type: SuccessSource;
  created_at: string;
  category_name: string;
}

export interface DailyTask {
  id: string;
  text: string;
  completed: boolean;
  date: string;
  rollover_count: number;
  order_index: number;
  /** Pinned to the daily focus zone; any number of a day's tasks may be starred. */
  is_black_star?: boolean;
  /**
   * Tier-2 daily priority ("משימה חשובה"): stays in the regular draggable list with an orange
   * flag. Never true together with is_black_star (the star supersedes it) or on an empty row.
   */
  is_important?: boolean;
  /** Long-form details ("פתק משימה"), edited in DailyTaskNoteModal; "" once cleared. */
  notes?: string;
  /** ms of the last create / edit / toggle / move; the newer copy wins a cloud merge. */
  updated_at?: number;
}

/** The `habit_topics` setting: the user's ordered topic catalog and when it last changed. */
export interface HabitTopicsSetting {
  items: string[];
  updated_at: number;
}

/** One "📌 לזכור לעשות" item: an open-ended to-do outside the 6 daily slots. */
export interface BacklogTask {
  id: string;
  text: string;
  /** Longer details / links / thoughts, edited in the note modal. */
  notes?: string;
  completed: boolean;
  /** Display position among the active items (drag-and-drop). */
  order: number;
  created_at: number;
  /** ms of the last edit / toggle / move; the newer copy wins a cloud merge. */
  updated_at: number;
}

/** The `backlog_tasks` app setting: items plus tombstones of permanently deleted / promoted ids. */
export interface BacklogSetting {
  items: BacklogTask[];
  deleted_ids: string[];
}

export type OneThingBucket = "personal" | "professional";

/** Legacy "הדבר האחד של השבוע" (retired): parsed and preserved only, never shown. */
export interface OneThingWeeklyFocus {
  text: string;
  /** Which world this week's focus serves (optional). */
  sourceCategoryId?: string | null;
  /** ms of the last 20-minute weekly planning session. */
  lastPlannedAt?: number | null;
  weeklyIntervalDays: number;
  /** ms of the last edit; the newer copy wins a cloud merge. */
  updatedAt: number;
}

/** One world's compass, keyed by the real `bw_categories` id. */
export interface OneThingWorldEntry {
  categoryId: string;
  bucket: OneThingBucket;
  /** "תמונה גדולה": the long-term compass. */
  bigPicture: string;
  /** "הדבר האחד של התקופה": the single active domino. */
  activeOneThing: string;
  /** Optional link to a sub-world / item of this world in bw_bubbles. */
  activeBubbleId?: string | null;
  /** Legacy "הצעד הקטן עכשיו" (retired from the UI); kept when an older payload has it. */
  smallFocus?: string;
  /** Deep-review cadence in days. */
  intervalDays: number;
  lastReviewedAt?: number | null;
  /** Explicit next deep review (ms), so staggered dates need no fake past reviews. */
  nextReviewAt?: number | null;
  /** ms of the last edit; each world merges independently by this clock. */
  updatedAt: number;
}

/** "🧭 הכיוון והדלק שלי": the 90-day purpose card. */
export interface PurposeCard {
  /** "הכיוון שלי לתקופה". */
  direction: string;
  /** "הדלק שלי — Big Why". */
  bigWhy: string;
  lastReviewedAt: number | null;
  /** Next 90-day review (ms); null until the card is first filled or reviewed. */
  nextReviewDate: number | null;
  /** ms of the last edit; the newer copy wins a cloud merge. */
  updatedAt: number;
}

export type PriorityLevel = "year" | "month" | "week" | "today";

/** "🎯 סולם עדיפויות": one top priority per level. `today` is also edited in משימות להיום. */
export interface PriorityLadder extends Record<PriorityLevel, string> {
  /** ms of the last edit or weekly confirmation; null = never. */
  lastUpdatedAt: number | null;
  /** Per-level clocks, so edits to different levels on two devices both survive. */
  fieldUpdatedAt: Record<PriorityLevel, number>;
}

/** The `one_thing` app setting. */
export interface OneThingState {
  /** Legacy weekly focus (retired from the UI); carried untouched when an older payload has it. */
  weeklyFocus?: OneThingWeeklyFocus;
  /** ms when the initial 6-world setup was completed (review dates were staggered then). */
  setupCompletedAt?: number | null;
  /** Absent in older payloads and until first edited (see purposeOf). */
  purposeCard?: PurposeCard;
  /** Absent in older payloads and until first edited (see ladderOf). */
  priorityLadder?: PriorityLadder;
  worlds: Record<string, OneThingWorldEntry>;
}

export interface AppSnapshot {
  categories: Category[];
  bubbles: Bubble[];
  colorRoles: ColorRoles;
  pageLabels: PageLabels;
  listViews: Record<string, boolean>;
  triangleTypes: TriangleType[];
  dailyTasks: DailyTask[];
  successes: Success[];
  deletedIds: string[];
  /** Absent until the topic list is first edited (the starter suggestions are shown meanwhile). */
  habitTopics?: HabitTopicsSetting;
  /** Absent until the first backlog item is added on any device. */
  backlog?: BacklogSetting;
  /** "🎯 הדבר האחד" focus system (`one_thing` app setting); absent until first edited. */
  oneThing?: OneThingState;
  /**
   * Version tag of the world/sub-world structure (`hierarchy_epoch` app setting). Written only by
   * one-off cloud reorganizations; a device whose tag differs adopts the cloud structure once.
   */
  hierarchyEpoch?: string;
}

export type DrillNode =
  | { kind: "root" }
  | { kind: "category"; id: string }
  | { kind: "bubble"; id: string };

export interface Breadcrumb {
  id: string;
  label: string;
  node: DrillNode;
}
