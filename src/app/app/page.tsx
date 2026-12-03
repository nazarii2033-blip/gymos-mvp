"use client";

import { toPng } from "html-to-image";
import Link from "next/link";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  BarChart3,
  Bell,
  Check,
  ChevronRight,
  Clock3,
  Dumbbell,
  Flame,
  Heart,
  Home,
  LockKeyhole,
  LogOut,
  Medal,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  TimerReset,
  Trash2,
  Trophy,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import {
  FormEvent,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  challengeScore,
  detectPersonalRecords,
  isInCurrentWeek,
  workoutSchema,
  type Workout,
  type ExerciseLog,
} from "@/lib/domain";
import {
  createDemoStore,
  DEMO_PEOPLE,
  emptyStore,
  EXERCISES,
  type AppStore,
  type UserChallenge,
} from "@/lib/demo";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type View = "home" | "workout" | "progress" | "challenges" | "leaderboard" | "friends" | "profile";
type CatalogExercise = { id: string; name: string; muscle: string; bodyweight: boolean };
type LeaderboardEntry = { user_id: string; username: string; display_name: string; workouts_count: number };
type BattleLeaderboardEntry = {
  user_id: string;
  username: string;
  display_name: string;
  battles_count: number;
  wins: number;
  ties: number;
  losses: number;
  points: number;
};
type ChallengeApiRow = {
  id: string;
  kind: "workouts" | "exercise";
  title: string;
  description: string;
  created_by: string;
  status: "pending" | "active" | "completed" | "cancelled";
  starts_at: string;
  ends_at: string;
  target_workouts: number | null;
  exercise_id: string | null;
  baseline_kg: number | string | null;
  target_kg: number | string | null;
  verification_standard: "casual" | "verified_only";
  verificationPending?: boolean;
  myStatus: "pending" | "accepted" | "rejected";
  participants: Array<{ participant_id: string; username: string; progress: number }>;
};
type OnlineSearchResult = {
  query: string;
  profile: { id: string; username: string; display_name: string } | null;
};

function mapChallengeRow(challenge: ChallengeApiRow, userId: string): UserChallenge {
  const me = challenge.participants.find((participant) => participant.participant_id === userId);
  const opponent = challenge.participants.find((participant) => participant.participant_id !== userId);
  return {
    id: challenge.id,
    kind: challenge.kind,
    verificationStandard: challenge.verification_standard,
    title: challenge.title,
    description: challenge.description,
    startsAt: challenge.starts_at,
    endsAt: challenge.ends_at,
    targetWorkouts: challenge.target_workouts ?? undefined,
    exerciseId: challenge.exercise_id ?? undefined,
    baselineKg: challenge.baseline_kg === null ? undefined : Number(challenge.baseline_kg),
    targetKg: challenge.target_kg === null ? undefined : Number(challenge.target_kg),
    myScore: me?.progress ?? 0,
    opponent: opponent?.username ?? "учасник",
    opponentScore: opponent?.progress ?? 0,
    accepted: challenge.myStatus === "accepted",
    pendingInvitation: challenge.myStatus === "pending",
    isCreator: challenge.created_by === userId,
    status: challenge.status,
    verificationPending: challenge.verificationPending,
  };
}

const NAV_ITEMS = [
  { id: "home", label: "Огляд", icon: Home },
  { id: "workout", label: "Тренування", icon: Dumbbell },
  { id: "progress", label: "Прогрес", icon: BarChart3 },
  { id: "challenges", label: "Батли", icon: Trophy },
  { id: "leaderboard", label: "Рейтинг", icon: Medal },
  { id: "friends", label: "Друзі", icon: UsersRound },
  { id: "profile", label: "Профіль", icon: UserRound },
] as const;

const formatDate = (value: string, options?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("uk-UA", options ?? { day: "numeric", month: "short" }).format(new Date(value));
const createId = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

function newWorkout(): Workout {
  return {
    id: createId(),
    title: "Силове тренування",
    date: new Date().toISOString(),
    completed: false,
    exercises: [],
  };
}

function IconButton({
  label,
  onClick,
  children,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button className="icon-button" type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export default function AppPage() {
  const [view, setView] = useState<View>("home");
  const [store, setStore] = useState<AppStore>(emptyStore);
  const [exerciseCatalog, setExerciseCatalog] = useState<CatalogExercise[]>(EXERCISES);
  const [ready, setReady] = useState(false);
  const [demo, setDemo] = useState(false);
  const [hasAccount, setHasAccount] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [leaderboardRows, setLeaderboardRows] = useState<LeaderboardEntry[]>([]);
  const [battleLeaderboardRows, setBattleLeaderboardRows] = useState<BattleLeaderboardEntry[]>([]);
  const [leaderboardMode, setLeaderboardMode] = useState<"workouts" | "battles">("workouts");
  const [toast, setToast] = useState("");
  const [restSeconds, setRestSeconds] = useState(0);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const [friendQuery, setFriendQuery] = useState("");
  const [onlineSearchResult, setOnlineSearchResult] = useState<OnlineSearchResult | null>(null);
  const [chartExercise, setChartExercise] = useState("bench");
  const [showChallengeForm, setShowChallengeForm] = useState(false);
  const [refreshingBattles, setRefreshingBattles] = useState(false);
  const [challengeKind, setChallengeKind] = useState<"workouts" | "exercise">("workouts");
  const [verificationStandard, setVerificationStandard] = useState<"casual" | "verified_only">("casual");
  const [shareRecord, setShareRecord] = useState<ReturnType<typeof detectPersonalRecords>[number] | null>(null);
  const [shareBattle, setShareBattle] = useState<UserChallenge | null>(null);
  const [caption, setCaption] = useState("");
  const [savingCard, setSavingCard] = useState(false);
  const [savingWorkout, setSavingWorkout] = useState(false);
  const [workoutError, setWorkoutError] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let removeDemoQueryTimer: number | undefined;
    async function initialize() {
      try {
        const exerciseResponse = await fetch("/api/exercises");
        if (exerciseResponse.ok) {
          const payload = await exerciseResponse.json() as { exercises: Array<{ id: string; name_uk: string; muscle_group: string; bodyweight: boolean }> };
          if (!cancelled) setExerciseCatalog(payload.exercises.map((exercise) => ({
            id: exercise.id, name: exercise.name_uk, muscle: exercise.muscle_group, bodyweight: exercise.bodyweight,
          })));
        } else if (!cancelled) {
          setToast("Не вдалося оновити каталог; показані стандартні вправи.");
        }
      } catch {
        if (!cancelled) setToast("Не вдалося з’єднатися з каталогом; показані стандартні вправи.");
      }
      const isDemoLink = new URLSearchParams(window.location.search).get("demo") === "1";
      let initialStore = emptyStore();
      if (isDemoLink) {
        initialStore = createDemoStore();
        setDemo(true);
        localStorage.setItem("gymos-demo-mode", "true");
        removeDemoQueryTimer = window.setTimeout(() => window.history.replaceState({}, "", "/app"), 0);
      } else {
        const saved = localStorage.getItem("gymos-store-v1");
        if (saved) {
          try {
            initialStore = JSON.parse(saved) as AppStore;
            setDemo(localStorage.getItem("gymos-demo-mode") === "true");
          } catch {
            initialStore = emptyStore();
          }
        }
      }
      if (cancelled) return;
      setStore(initialStore);

      const client = isDemoLink ? null : createSupabaseBrowserClient();
      if (client) {
        const { data: { user } } = await client.auth.getUser();
        if (user && !cancelled) {
          setHasAccount(true);
          setAccountId(user.id);
          setDemo(false);
          let savedDraft: Workout | null = null;
          try {
            const draft = localStorage.getItem("gymos-account-draft-v1");
            if (draft) savedDraft = JSON.parse(draft) as Workout;
          } catch {
            localStorage.removeItem("gymos-account-draft-v1");
          }
          const [workoutResponse, friendResponse, challengeResponse, profileResponse, leaderboardResponse, battleLeaderboardResponse] = await Promise.all([
            fetch("/api/workouts"),
            fetch("/api/friends"),
            fetch("/api/challenges"),
            fetch("/api/profile"),
            fetch("/api/leaderboard"),
            fetch("/api/leaderboard?type=battles"),
          ]);
          const updates: Partial<AppStore> = { draft: savedDraft };
          if (workoutResponse.ok) {
            const payload = await workoutResponse.json() as { workouts: Workout[] };
            updates.workouts = payload.workouts;
          }
          if (friendResponse.ok) {
            const payload = await friendResponse.json() as { friends: Array<{ id: string; username: string; display_name: string; status: "accepted" | "incoming" | "outgoing"; requestId?: string }> };
            updates.friends = payload.friends.map((friend) => ({
              id: friend.id,
              username: friend.username,
              displayName: friend.display_name,
              workoutsThisWeek: 0,
              status: friend.status,
              requestId: friend.requestId,
            }));
          }
          if (challengeResponse.ok) {
            const payload = await challengeResponse.json() as { challenges: ChallengeApiRow[] };
            updates.challenges = payload.challenges.map((challenge) => mapChallengeRow(challenge, user.id));
          }
          if (profileResponse.ok) {
            const payload = await profileResponse.json() as { profile: { username: string; display_name: string; bio: string; is_private: boolean } };
            updates.profile = {
              username: payload.profile.username,
              displayName: payload.profile.display_name,
              bio: payload.profile.bio,
              isPrivate: payload.profile.is_private,
            };
          }
          if (leaderboardResponse.ok) {
            const payload = await leaderboardResponse.json() as { rows: LeaderboardEntry[] };
            setLeaderboardRows(payload.rows);
          }
          if (battleLeaderboardResponse.ok) {
            const payload = await battleLeaderboardResponse.json() as { rows: BattleLeaderboardEntry[] };
            setBattleLeaderboardRows(payload.rows);
          }
          if (!cancelled) setStore((current) => ({ ...current, ...updates }));
        }
      }
      if (!cancelled) setReady(true);
    }
    void initialize();
    return () => {
      cancelled = true;
      if (removeDemoQueryTimer) window.clearTimeout(removeDemoQueryTimer);
    };
  }, []);

  useEffect(() => {
    const username = friendQuery.trim().replace(/^@/, "");
    if (!hasAccount || username.length < 3) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/friends?username=${encodeURIComponent(username)}`)
        .then(async (response) => response.ok ? response.json() as Promise<{ profile: { id: string; username: string; display_name: string } }> : null)
        .then((result) => { if (!cancelled) setOnlineSearchResult({ query: username, profile: result?.profile ?? null }); })
        .catch(() => { if (!cancelled) setOnlineSearchResult({ query: username, profile: null }); });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [friendQuery, hasAccount]);

  useEffect(() => {
    if (!ready) return;
    try {
      if (hasAccount) {
        if (store.draft) localStorage.setItem("gymos-account-draft-v1", JSON.stringify(store.draft));
        else localStorage.removeItem("gymos-account-draft-v1");
      } else {
        localStorage.setItem("gymos-store-v1", JSON.stringify(store));
        localStorage.setItem("gymos-demo-mode", String(demo));
      }
    } catch {
      window.setTimeout(() => setToast("Не вдалося зберегти дані в браузері."), 0);
    }
  }, [store, demo, ready, hasAccount]);

  useEffect(() => {
    if (restSeconds <= 0) return;
    const timer = window.setInterval(() => setRestSeconds((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [restSeconds]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const completed = store.workouts.filter((workout) => workout.completed);
  const records = detectPersonalRecords(completed);
  const workoutsThisWeek = completed.filter((workout) => isInCurrentWeek(new Date(workout.date))).length;
  const volumeThisWeek = completed
    .filter((workout) => isInCurrentWeek(new Date(workout.date)))
    .flatMap((workout) => workout.exercises)
    .flatMap((exercise) => exercise.sets.map((set) => set.weight * set.reps))
    .reduce((sum, volume) => sum + volume, 0);
  const filteredExercises = exerciseCatalog.filter((exercise) =>
    `${exercise.name} ${exercise.muscle}`.toLocaleLowerCase("uk").includes(exerciseQuery.toLocaleLowerCase("uk")),
  );
  const chartWorkouts = completed
    .filter((workout) => workout.exercises.some((exercise) => exercise.exerciseId === chartExercise))
    .slice()
    .reverse();
  const chartExerciseName = exerciseCatalog.find((exercise) => exercise.id === chartExercise)?.name ?? "Вправа";

  function notify(message: string) {
    setToast(message);
  }

  async function refreshBattleData() {
    if (!hasAccount || refreshingBattles) return;
    setRefreshingBattles(true);
    try {
      const [challengeResponse, leaderboardResponse] = await Promise.all([
        fetch("/api/challenges"),
        fetch("/api/leaderboard?type=battles"),
      ]);
      if (!challengeResponse.ok) {
        notify("Не вдалося оновити батли та рахунок.");
        return;
      }
      const challengePayload = await challengeResponse.json() as { challenges: ChallengeApiRow[] };
      setStore((current) => ({
        ...current,
        challenges: challengePayload.challenges.map((challenge) => mapChallengeRow(challenge, accountId)),
      }));
      if (!leaderboardResponse.ok) {
        notify("Батли оновлено, але не вдалося оновити рейтинг.");
        return;
      }
      const leaderboardPayload = await leaderboardResponse.json() as { rows: BattleLeaderboardEntry[] };
      setBattleLeaderboardRows(leaderboardPayload.rows);
      notify("Рахунок і рейтинг батлів оновлено.");
    } catch {
      notify("Немає з'єднання із сервером. Спробуй оновити батли ще раз.");
    } finally {
      setRefreshingBattles(false);
    }
  }

  function loadDemo() {
    if (hasAccount) return notify("Демо доступне лише без входу в акаунт.");
    if (store.workouts.length && !window.confirm("Замінити поточні локальні дані демонстраційним набором?")) return;
    setStore(createDemoStore());
    setDemo(true);
    setHasAccount(false);
    setAccountId("");
    setView("home");
    notify("Демо-дані завантажено. Вони зберігаються лише в цьому браузері.");
  }

  function clearDemo() {
    if (!window.confirm("Очистити локальні тренування, друзів і виклики?")) return;
    setStore(emptyStore());
    setDemo(false);
    localStorage.removeItem("gymos-store-v1");
    localStorage.removeItem("gymos-demo-mode");
    notify("Локальні дані очищено.");
  }

  function beginWorkout() {
    setStore((current) => ({ ...current, draft: current.draft ?? newWorkout() }));
    setView("workout");
    setWorkoutError("");
  }

  function updateDraft(update: (draft: Workout) => Workout) {
    setStore((current) => current.draft ? { ...current, draft: update(current.draft) } : current);
  }

  function addExercise(exercise: CatalogExercise) {
    const entry: ExerciseLog = {
      id: createId(),
      exerciseId: exercise.id,
      name: exercise.name,
      bodyweight: exercise.bodyweight,
      sets: [{ id: createId(), weight: exercise.bodyweight ? 0 : 20, reps: 8, rpe: null }],
    };
    updateDraft((draft) => ({ ...draft, exercises: [...draft.exercises, entry] }));
    setExerciseQuery("");
  }

  async function completeWorkout() {
    if (!store.draft || savingWorkout) return;
    const result = workoutSchema.safeParse({ ...store.draft, completed: true, date: new Date().toISOString() });
    if (!result.success) {
      setWorkoutError("Перевір вагу, повторення та додай хоча б один підхід до кожної вправи.");
      return;
    }
    setSavingWorkout(true);
    try {
      if (hasAccount) {
        try {
        const response = await fetch("/api/workouts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(result.data),
        });
        if (!response.ok) {
          const body = await response.json() as { error?: string };
          setWorkoutError(body.error ?? "Не вдалося зберегти тренування в акаунті. Чернетку збережено.");
          return;
        }
      } catch {
        setWorkoutError("Немає з'єднання із сервером. Чернетку збережено, спробуй ще раз.");
        return;
      }
      }
      setStore((current) => ({
        ...current,
        draft: null,
        workouts: [result.data, ...current.workouts],
      }));
      setWorkoutError("");
      setView("home");
      setRestSeconds(0);
      notify(hasAccount ? "Тренування збережено в акаунті." : "Тренування збережено лише у цьому браузері.");
    } finally {
      setSavingWorkout(false);
    }
  }

  function cancelWorkout() {
    if (!store.draft) return;
    if (!window.confirm("Скасувати тренування та видалити чернетку?")) return;
    setStore((current) => ({ ...current, draft: null }));
    setView("home");
    setWorkoutError("");
  }

  async function deleteWorkout(workoutId: string) {
    if (!window.confirm("Видалити це тренування з локальної історії?")) return;
    if (hasAccount) {
      try {
        const response = await fetch(`/api/workouts?id=${encodeURIComponent(workoutId)}`, { method: "DELETE" });
        if (!response.ok) {
          notify("Не вдалося видалити тренування з акаунта.");
          return;
        }
      } catch {
        notify("Немає з'єднання із сервером. Тренування не видалено.");
        return;
      }
    }
    setStore((current) => ({ ...current, workouts: current.workouts.filter((workout) => workout.id !== workoutId) }));
    notify("Тренування видалено.");
  }

  function updateSet(exerciseId: string, setId: string, field: "weight" | "reps" | "rpe", value: string) {
    updateDraft((draft) => ({
      ...draft,
      exercises: draft.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.map((set) => set.id !== setId ? set : {
          ...set,
          [field]: value === "" ? (field === "rpe" ? null : 0) : Number(value),
        }),
      }),
    }));
  }

  function addSet(exerciseId: string) {
    updateDraft((draft) => ({
      ...draft,
      exercises: draft.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: [...exercise.sets, { id: createId(), weight: exercise.sets.at(-1)?.weight ?? 20, reps: exercise.sets.at(-1)?.reps ?? 8, rpe: null }],
      }),
    }));
  }

  function moveExercise(index: number, offset: number) {
    updateDraft((draft) => {
      const next = [...draft.exercises];
      const target = index + offset;
      if (target < 0 || target >= next.length) return draft;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...draft, exercises: next };
    });
  }

  async function handleChallengeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const opponent = String(form.get("opponent") ?? "");
    const days = Number(form.get("days"));
    const now = new Date();
    if (title.length < 3 || !opponent || days < 1 || days > 30) {
      notify("Перевір назву, друга та тривалість виклику.");
      return;
    }
    if (challengeKind === "exercise" && Number(form.get("targetKg")) <= Number(form.get("baseline"))) {
      notify("Цільова вага має бути більшою за базову.");
      return;
    }
    const challenge: UserChallenge = {
      id: createId(),
      kind: challengeKind,
      verificationStandard: challengeKind === "exercise" ? verificationStandard : "casual",
      title,
      description: challengeKind === "workouts" ? "Ціль за кількістю тренувань." : "Порівнюємо прогрес із власною базою.",
      startsAt: now.toISOString(),
      endsAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
      targetWorkouts: challengeKind === "workouts" ? Number(form.get("target")) : undefined,
      exerciseId: challengeKind === "exercise" ? String(form.get("exercise")) : undefined,
      baselineKg: challengeKind === "exercise" ? Number(form.get("baseline")) : undefined,
      targetKg: challengeKind === "exercise" ? Number(form.get("targetKg")) : undefined,
      opponent,
      opponentScore: 0,
      accepted: false,
      isCreator: true,
      status: "pending",
    };
    if (hasAccount) {
      const friend = store.friends.find((item) => item.username === opponent && item.status === "accepted");
      if (!friend) {
        notify("Батл можна створити лише з підтвердженим другом.");
        return;
      }
      const response = await fetch("/api/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: challengeKind,
          title,
          description: challenge.description,
          startsAt: challenge.startsAt,
          endsAt: challenge.endsAt,
          verificationStandard: challengeKind === "exercise" ? verificationStandard : "casual",
          opponentId: friend.id,
          ...(challengeKind === "workouts" ? { targetWorkouts: challenge.targetWorkouts } : {
            exerciseId: challenge.exerciseId,
            baselineKg: challenge.baselineKg,
            targetKg: challenge.targetKg,
          }),
        }),
      });
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        notify(body.error ?? "Не вдалося створити батл.");
        return;
      }
      const body = await response.json() as { id: string };
      challenge.id = body.id;
      notify("Запрошення надіслано другу.");
    }
    setStore((current) => ({ ...current, challenges: [challenge, ...current.challenges] }));
    setShowChallengeForm(false);
    event.currentTarget.reset();
    if (!hasAccount) notify("Запрошення збережено лише в локальному демо.");
  }

  async function updateFriendStatus(id: string, status: "accepted" | "outgoing" | "rejected") {
    const friend = store.friends.find((item) => item.id === id);
    if (hasAccount && friend?.requestId) {
      if (status === "outgoing") {
        const response = await fetch(`/api/friends?id=${encodeURIComponent(friend.requestId)}`, { method: "DELETE" });
        if (!response.ok) return notify("Не вдалося скасувати запит.");
        setStore((current) => ({ ...current, friends: current.friends.filter((item) => item.id !== id) }));
        return notify("Запит скасовано.");
      }
      const response = await fetch("/api/friends", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: friend.requestId, action: status === "accepted" ? "accept" : "reject" }),
      });
      if (!response.ok) return notify("Не вдалося прийняти запит.");
    }
    if (status === "rejected") {
      setStore((current) => ({ ...current, friends: current.friends.filter((item) => item.id !== id) }));
      return notify("Запит відхилено.");
    }
    setStore((current) => ({
      ...current,
      friends: current.friends.map((friend) => friend.id === id ? { ...friend, status } : friend),
    }));
    notify(status === "accepted" ? (hasAccount ? "Запит прийнято." : "Запит прийнято в демо.") : "Запит надіслано в демо.");
  }

  async function addFriend(person: { id?: string; username: string; displayName: string }) {
    if (hasAccount) {
      const response = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: person.username }),
      });
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        return notify(body.error ?? "Не вдалося надіслати запит.");
      }
      const body = await response.json() as { requestId: string };
      setStore((current) => ({
        ...current,
        friends: [...current.friends, {
          id: person.id ?? createId(), username: person.username, displayName: person.displayName,
          workoutsThisWeek: 0, status: "outgoing", requestId: body.requestId,
        }],
      }));
      notify("Запит надіслано.");
      return;
    }
    setStore((current) => ({ ...current, friends: [...current.friends, {
      id: createId(), username: person.username, displayName: person.displayName,
      workoutsThisWeek: 0, status: "outgoing",
    }] }));
    notify("Запит збережено лише в локальному демо.");
  }

  async function removeFriend(friend: AppStore["friends"][number]) {
    if (hasAccount) {
      const response = await fetch(`/api/friends?friendId=${encodeURIComponent(friend.id)}`, { method: "DELETE" });
      if (!response.ok) return notify("Не вдалося видалити друга.");
    }
    setStore((current) => ({ ...current, friends: current.friends.filter((item) => item.id !== friend.id) }));
    notify("Друга видалено зі списку.");
  }

  async function respondToChallenge(challenge: UserChallenge, action: "accept" | "reject") {
    if (hasAccount) {
      const response = await fetch("/api/challenges", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: challenge.id, action }),
      });
      if (!response.ok) return notify("Не вдалося оновити запрошення.");
    }
    setStore((current) => ({
      ...current,
      challenges: action === "reject"
        ? current.challenges.filter((item) => item.id !== challenge.id)
        : current.challenges.map((item) => item.id === challenge.id
          ? { ...item, accepted: true, pendingInvitation: false, status: "active" }
          : item),
    }));
    notify(action === "accept" ? (hasAccount ? "Батл прийнято." : "Батл прийнято в демо.") : "Запрошення відхилено.");
  }

  async function cancelChallenge(challenge: UserChallenge) {
    if (!window.confirm("Скасувати цей батл?")) return;
    if (hasAccount) {
      const response = await fetch(`/api/challenges?id=${encodeURIComponent(challenge.id)}`, { method: "DELETE" });
      if (!response.ok) return notify("Не вдалося скасувати батл.");
    }
    setStore((current) => ({ ...current, challenges: current.challenges.filter((item) => item.id !== challenge.id) }));
    notify("Батл скасовано.");
  }

  async function saveProfile() {
    if (!hasAccount) return notify("Профіль зберігається лише у цьому браузері.");
    const response = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: store.profile.username,
        displayName: store.profile.displayName,
        bio: store.profile.bio,
        isPrivate: store.profile.isPrivate,
      }),
    });
    if (!response.ok) {
      const body = await response.json() as { error?: string };
      return notify(body.error ?? "Не вдалося зберегти профіль.");
    }
    notify("Профіль збережено.");
  }

  async function signOut() {
    const client = createSupabaseBrowserClient();
    if (!client) return;
    await client.auth.signOut();
    localStorage.removeItem("gymos-account-draft-v1");
    setHasAccount(false);
    setAccountId("");
    setLeaderboardRows([]);
    setBattleLeaderboardRows([]);
    setDemo(false);
    setStore(emptyStore());
    setView("home");
    notify("Ви вийшли з акаунта.");
  }

  async function requestAccountDeletion() {
    if (!window.confirm("Надіслати запит на видалення акаунта й пов'язаних даних? Адміністратор опрацює його вручну.")) return;
    const response = await fetch("/api/account-deletion", { method: "POST" });
    if (!response.ok) return notify("Не вдалося надіслати запит на видалення.");
    notify("Запит записано. Підтвердження видалення надійде окремо.");
  }

  async function exportCard(share = false) {
    if (!cardRef.current || (!shareRecord && !shareBattle)) return;
    setSavingCard(true);
    try {
      const dataUrl = await toPng(cardRef.current, { pixelRatio: 2, cacheBust: true });
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const filename = shareBattle ? "gymos-battle-result.png" : "gymos-achievement.png";
      const file = new File([blob], filename, { type: "image/png" });
      if (share && navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: shareBattle ? "Результат батлу GYMOS" : "Моє досягнення GYMOS",
          text: caption || (shareBattle ? `Результат батлу «${shareBattle.title}»` : "Train hard. Prove it."),
          files: [file],
        });
      } else {
        const link = document.createElement("a");
        link.download = filename;
        link.href = dataUrl;
        link.click();
        notify("PNG-картку завантажено.");
      }
    } catch {
      notify("Не вдалося створити картку. Спробуй ще раз.");
    } finally {
      setSavingCard(false);
    }
  }

  const openShare = (record: ReturnType<typeof detectPersonalRecords>[number]) => {
    setShareRecord(record);
    setShareBattle(null);
    setCaption("");
  };

  function renderWorkoutEditor() {
    const draft = store.draft;
    if (!draft) {
      return (
        <section className="empty-state workout-start">
          <div className="empty-icon"><Dumbbell size={26} /></div>
          <p className="eyebrow">НОВИЙ СТАРТ</p>
          <h2>Готовий до роботи?</h2>
          <p>Створи тренування. Чернетка автоматично збережеться у цьому браузері.</p>
          <button className="button button-primary" onClick={beginWorkout}><Plus size={17} /> Почати тренування</button>
          {completed.length > 0 && <button className="text-button" onClick={() => setView("home")}>До історії тренувань</button>}
        </section>
      );
    }
    const previous = completed.flatMap((workout) => workout.exercises)
      .filter((exercise) => draft.exercises.some((item) => item.exerciseId === exercise.exerciseId));
    const previousById = new Map<string, number>();
    for (const item of previous) {
      const heaviest = Math.max(...item.sets.map((set) => set.weight));
      previousById.set(item.exerciseId, Math.max(previousById.get(item.exerciseId) ?? 0, heaviest));
    }
    return (
      <div className="workout-layout">
        <div className="workout-main">
          <div className="panel workout-title-panel">
            <label className="field-label" htmlFor="workout-title">Назва тренування</label>
            <input id="workout-title" className="text-input title-input" maxLength={100} value={draft.title} onChange={(event) => updateDraft((value) => ({ ...value, title: event.target.value }))} />
            <span className="autosave"><ShieldCheck size={14} /> Чернетка зберігається автоматично</span>
          </div>
          <div className="exercise-search panel">
            <Search size={18} />
            <input aria-label="Пошук вправи" placeholder="Знайти вправу..." value={exerciseQuery} onChange={(event) => setExerciseQuery(event.target.value)} />
            <span className="search-count">{filteredExercises.length}</span>
          </div>
          {exerciseQuery && <div className="exercise-results panel">{filteredExercises.map((exercise) => <button key={exercise.id} className="exercise-result" onClick={() => addExercise(exercise)}><span><strong>{exercise.name}</strong><small>{exercise.muscle}{exercise.bodyweight ? " · власна вага" : " · зі штангою / обтяженням"}</small></span><Plus size={17} /></button>)}</div>}
          {draft.exercises.length === 0 && <div className="empty-state compact"><Dumbbell size={22} /><p>Додай першу вправу через пошук вище.</p></div>}
          <div className="exercise-stack">
            {draft.exercises.map((exercise, index) => (
              <article className="panel exercise-card" key={exercise.id}>
                <header className="exercise-card-header">
                  <div className="exercise-heading"><span className="exercise-number">{String(index + 1).padStart(2, "0")}</span><div><h3>{exercise.name}</h3><p>{exercise.bodyweight ? "Власна вага" : "Вага в кілограмах"}{previousById.has(exercise.exerciseId) && <span className="previous-performance"> · раніше до {previousById.get(exercise.exerciseId)} кг</span>}</p></div></div>
                  <div className="exercise-actions">
                    <IconButton label="Перемістити вище" disabled={index === 0} onClick={() => moveExercise(index, -1)}><ArrowUp size={15} /></IconButton>
                    <IconButton label="Перемістити нижче" disabled={index === draft.exercises.length - 1} onClick={() => moveExercise(index, 1)}><ArrowDown size={15} /></IconButton>
                    <IconButton label="Видалити вправу" onClick={() => updateDraft((value) => ({ ...value, exercises: value.exercises.filter((item) => item.id !== exercise.id) }))}><Trash2 size={15} /></IconButton>
                  </div>
                </header>
                <div className="sets-head"><span>ПІДХІД</span><span>ВАГА, КГ</span><span>ПОВТ.</span><span>RPE</span><span /></div>
                {exercise.sets.map((set, setIndex) => <div className="set-row" key={set.id}>
                  <span className="set-index">{setIndex + 1}</span>
                  <input aria-label={`Вага, підхід ${setIndex + 1}`} type="number" min="0" max="1000" step="0.5" value={exercise.bodyweight ? "—" : set.weight} disabled={exercise.bodyweight} onChange={(event) => updateSet(exercise.id, set.id, "weight", event.target.value)} />
                  <input aria-label={`Повторення, підхід ${setIndex + 1}`} type="number" min="1" max="1000" step="1" value={set.reps} onChange={(event) => updateSet(exercise.id, set.id, "reps", event.target.value)} />
                  <input aria-label={`RPE, підхід ${setIndex + 1}`} type="number" min="1" max="10" step="0.5" placeholder="—" value={set.rpe ?? ""} onChange={(event) => updateSet(exercise.id, set.id, "rpe", event.target.value)} />
                  <IconButton label="Видалити підхід" disabled={exercise.sets.length === 1} onClick={() => updateDraft((value) => ({ ...value, exercises: value.exercises.map((item) => item.id === exercise.id ? { ...item, sets: item.sets.filter((row) => row.id !== set.id) } : item) }))}><Minus size={15} /></IconButton>
                </div>)}
                <footer className="exercise-card-footer"><button className="text-button" onClick={() => addSet(exercise.id)}><Plus size={15} /> Додати підхід</button><button className="text-button rest-button" onClick={() => setRestSeconds(90)}><Clock3 size={15} /> Відпочинок 90 с</button></footer>
              </article>
            ))}
          </div>
          {workoutError && <p className="form-error" role="alert">{workoutError}</p>}
          <div className="workout-footer-actions"><button className="button button-quiet" disabled={savingWorkout} onClick={cancelWorkout}>Скасувати</button><button className="button button-primary" disabled={!draft.exercises.length || savingWorkout} onClick={completeWorkout}><Check size={17} /> {savingWorkout ? "Зберігаємо..." : "Завершити тренування"}</button></div>
        </div>
        <aside className="workout-side">
          <div className="panel timer-panel"><div className="side-panel-top"><TimerReset size={17} /><span>ВІДПОЧИНОК</span></div><strong>{String(Math.floor(restSeconds / 60)).padStart(2, "0")}:{String(restSeconds % 60).padStart(2, "0")}</strong><div className="timer-controls"><button onClick={() => setRestSeconds(60)}>1 хв</button><button onClick={() => setRestSeconds(90)}>1:30</button><button onClick={() => setRestSeconds(120)}>2 хв</button><IconButton label="Скинути таймер" onClick={() => setRestSeconds(0)}><X size={14} /></IconButton></div></div>
          <div className="panel note-panel"><div className="side-panel-top"><Activity size={16} /><span>ПІДКАЗКА</span></div><p>Записуй лише виконані повторення. Дані тренувань є самостійно внесеними, а не незалежно перевіреними.</p></div>
        </aside>
      </div>
    );
  }

  function renderHome() {
    const recent = completed.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
    const dashboardChallenges = [
      ...store.challenges.filter((challenge) => challenge.pendingInvitation),
      ...store.challenges.filter((challenge) => challenge.accepted),
    ].slice(0, 2);
    const firstName = store.profile.displayName.split(" ")[0] || "Атлете";
    const today = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long" }).format(new Date()).toLocaleUpperCase("uk");
    return <>
      <div className="welcome-row"><div><p className="eyebrow">СЬОГОДНІ, {today}</p><h1>Твоя робота, {firstName}<span className="lime-dot">.</span></h1><p className="welcome-subtitle">Послідовність — найкраще тренування.</p></div><button className="button button-primary start-button" onClick={beginWorkout}><Plus size={18} /> Почати тренування</button></div>
      {store.draft && <button className="resume-banner" onClick={() => setView("workout")}><span><span className="pulse-dot" /> Є незавершене тренування</span><span>Продовжити <ChevronRight size={16} /></span></button>}
      <div className="stats-grid">
          <article className="stat-card"><div className="stat-card-label"><span>ЦЬОГО ТИЖНЯ</span><Activity size={16} /></div><strong>{workoutsThisWeek}<small> / 4</small></strong><span className="stat-caption">тренувань завершено</span><div className="mini-progress"><span style={{ width: `${Math.min(100, workoutsThisWeek * 25)}%` }} /></div></article>
        <article className="stat-card"><div className="stat-card-label"><span>ОБСЯГ</span><Dumbbell size={16} /></div><strong>{volumeThisWeek > 0 ? Math.round(volumeThisWeek / 1000).toLocaleString("uk-UA") : "0"}<small> т</small></strong><span className="stat-caption">сума кг × повторення</span><span className="stat-detail">Лише зафіксовані підходи</span></article>
        <article className="stat-card"><div className="stat-card-label"><span>РЕКОРДИ</span><Award size={16} /></div><strong>{records.length}<small> PR</small></strong><span className="stat-caption">найважчий завершений підхід</span><span className="stat-detail">Оцінка за журналом, не сертифікат</span></article>
      </div>
      <div className="dashboard-grid">
        <section className="section-block recent-section"><div className="section-heading"><div><p className="eyebrow">ЖУРНАЛ</p><h2>Останні тренування</h2></div><button className="text-button" onClick={() => setView("progress")}>Уся історія <ChevronRight size={15} /></button></div>
          {recent.length === 0 ? <div className="empty-state small-empty"><div className="empty-icon"><Dumbbell size={22} /></div><h3>Тут починається прогрес</h3><p>Завершені тренування з&apos;являться в журналі.</p><button className="text-button" onClick={beginWorkout}>Записати перше <ArrowLeft className="arrow-rtl" size={15} /></button></div> : <div className="workout-list">{recent.map((workout) => <WorkoutRow key={workout.id} workout={workout} onDelete={deleteWorkout} />)}</div>}
        </section>
        <section className="section-block challenges-section"><div className="section-heading"><div><p className="eyebrow">РАЗОМ СИЛЬНІШІ</p><h2>Активні батли</h2></div><button className="icon-link" aria-label="Усі батли" onClick={() => setView("challenges")}><ChevronRight size={18} /></button></div>
          {dashboardChallenges.length === 0 ? <div className="empty-state small-empty"><div className="empty-icon"><Trophy size={21} /></div><h3>Кинь перший виклик</h3><p>Домовся з другом про посильну ціль.</p><button className="text-button" onClick={() => { setView("challenges"); setShowChallengeForm(true); }}>Створити батл <Plus size={15} /></button></div> : dashboardChallenges.map((challenge) => <ChallengeMini key={challenge.id} challenge={challenge} score={challengeScore(challenge, completed)} onAccept={challenge.pendingInvitation ? () => respondToChallenge(challenge, "accept") : undefined} />)}
        </section>
      </div>
      <section className="section-block pr-section"><div className="section-heading"><div><p className="eyebrow">НАЙВАЖЧИЙ ЗАВЕРШЕНИЙ ПІДХІД</p><h2>Особисті рекорди</h2></div><button className="text-button" onClick={() => setView("progress")}>Прогрес <ChevronRight size={15} /></button></div>
        {records.length === 0 ? <p className="quiet-empty">Після першого завершеного тренування тут з&apos;являться твої рекорди.</p> : <div className="record-grid">{records.slice(0, 3).map((record) => <article className="record-card" key={record.exerciseId}><div className="record-mark"><Medal size={17} /></div><div><span>{record.exerciseName}</span><strong>{record.weight}<small> кг × {record.reps}</small></strong><small className="record-date">{formatDate(record.date)}</small></div><IconButton label="Створити картку досягнення" onClick={() => openShare(record)}><Share2 size={16} /></IconButton></article>)}</div>}
      </section>
    </>;
  }

  function renderProgress() {
    const selectedData = chartWorkouts.map((workout) => {
      const exercise = workout.exercises.find((item) => item.exerciseId === chartExercise);
      return { date: formatDate(workout.date), kg: exercise ? Math.max(...exercise.sets.map((set) => set.weight)) : 0 };
    });
    return <>
      <div className="page-heading"><div><p className="eyebrow">ФАКТИ, НЕ ВІДЧУТТЯ</p><h1>Твій прогрес</h1><p>Рекорд означає найважчий записаний підхід у завершеному тренуванні.</p></div></div>
      <div className="stats-grid progress-stats"><article className="stat-card"><div className="stat-card-label"><span>ТРЕНУВАНЬ УСЬОГО</span><Dumbbell size={16} /></div><strong>{completed.length}</strong><span className="stat-caption">завершено у цьому браузері</span></article><article className="stat-card"><div className="stat-card-label"><span>ЦЬОГО ТИЖНЯ</span><Flame size={16} /></div><strong>{workoutsThisWeek}</strong><span className="stat-caption">з понеділка до неділі</span></article><article className="stat-card"><div className="stat-card-label"><span>ОСОБИСТІ РЕКОРДИ</span><Medal size={16} /></div><strong>{records.length}</strong><span className="stat-caption">найважчі записані підходи</span></article></div>
      <section className="panel chart-panel"><div className="section-heading chart-heading"><div><p className="eyebrow">ІСТОРІЯ НАВАНТАЖЕНЬ</p><h2>{chartExerciseName}</h2></div><label className="select-label"><span className="sr-only">Обрати вправу</span><select value={chartExercise} onChange={(event) => setChartExercise(event.target.value)}>{exerciseCatalog.filter((item) => !item.bodyweight).map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}</select></label></div>
        {selectedData.length === 0 ? <div className="chart-empty"><BarChart3 size={25} /><p>Додай цю вправу у завершене тренування, щоб побачити графік.</p></div> : <div className="chart-wrap"><Chart data={selectedData} /></div>}
        <p className="chart-disclaimer">Показано найбільшу вагу одного записаного підходу. Це не оцінка 1ПМ і не незалежна перевірка.</p>
      </section>
      <section className="section-block history-section"><div className="section-heading"><div><p className="eyebrow">ЖУРНАЛ</p><h2>Історія тренувань</h2></div></div>{completed.length === 0 ? <div className="empty-state small-empty"><p>Історія поки порожня.</p><button className="text-button" onClick={beginWorkout}>Записати тренування <Plus size={15} /></button></div> : <div className="workout-list">{completed.slice().sort((a, b) => b.date.localeCompare(a.date)).map((workout) => <WorkoutRow key={workout.id} workout={workout} onDelete={deleteWorkout} />)}</div>}</section>
      <section className="section-block"><div className="section-heading"><div><p className="eyebrow">ЗАФІКСОВАНІ РЕКОРДИ</p><h2>PR · найважчий підхід</h2></div></div>{records.length === 0 ? <p className="quiet-empty">Рекордів ще немає.</p> : <div className="record-grid">{records.map((record) => <article className="record-card" key={record.exerciseId}><div className="record-mark"><Medal size={17} /></div><div><span>{record.exerciseName}</span><strong>{record.weight}<small> кг × {record.reps}</small></strong><small className="record-date">{formatDate(record.date)}</small></div><IconButton label={`Поділитися: ${record.exerciseName}`} onClick={() => openShare(record)}><Share2 size={16} /></IconButton></article>)}</div>}</section>
    </>;
  }

  function renderChallenges() {
    return <>
      <div className="page-heading"><div><p className="eyebrow">ЧЕСНЕ ЗМАГАННЯ</p><h1>Батли</h1><p>Порівнюємо регулярність або прогрес у тій самій вправі. Логи не проходять незалежну перевірку.</p></div><div className="battle-heading-actions">{hasAccount && <button className="button button-secondary" onClick={() => void refreshBattleData()} disabled={refreshingBattles}><RefreshCw size={15} /> Оновити</button>}<button className="button button-primary" onClick={() => setShowChallengeForm((value) => !value)}><Plus size={17} /> Створити батл</button></div></div>
      {showChallengeForm && <form className="panel challenge-form" onSubmit={handleChallengeSubmit}><div className="form-top"><div><p className="eyebrow">НОВИЙ ВИКЛИК</p><h2>Домовся про ціль</h2></div><IconButton label="Закрити форму" onClick={() => setShowChallengeForm(false)}><X size={17} /></IconButton></div>
        {hasAccount && !store.friends.some((friend) => friend.status === "accepted") && <p className="form-error">Щоб запросити учасника, спочатку додай друга та дочекайся відповіді.</p>}
        <div className="segmented-control" role="group" aria-label="Тип батлу"><button type="button" className={challengeKind === "workouts" ? "selected" : ""} onClick={() => setChallengeKind("workouts")}>Тренування</button><button type="button" className={challengeKind === "exercise" ? "selected" : ""} onClick={() => setChallengeKind("exercise")}>Прогрес вправи</button></div>
        {challengeKind === "exercise" && <label className="form-field"><span>Стандарт результату</span><select value={verificationStandard} onChange={(event) => setVerificationStandard(event.target.value as "casual" | "verified_only")}><option value="casual">Звичайний батл — за журналом тренувань</option><option value="verified_only">Verified-only — лише схвалені докази</option></select><small>У verified-only батлі потрібен доказ одиночної спроби та рішення модератора.</small></label>}
        <div className="form-grid"><label className="form-field"><span>Назва</span><input name="title" required minLength={3} maxLength={80} placeholder="Наприклад, 3 тренування цього тижня" /></label><label className="form-field"><span>{hasAccount ? "Друг" : "Друг у демо"}</span><select name="opponent" required defaultValue=""><option value="" disabled>Обери учасника</option>{store.friends.filter((friend) => friend.status === "accepted").map((friend) => <option key={friend.id} value={friend.username}>@{friend.username}</option>)}</select></label>
          {challengeKind === "workouts" ? <label className="form-field"><span>Ціль, тренувань</span><input type="number" name="target" defaultValue={3} min={1} max={30} required /></label> : <><label className="form-field"><span>Вправа</span><select name="exercise" defaultValue="bench">{exerciseCatalog.filter((exercise) => !exercise.bodyweight).map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}</select></label><label className="form-field"><span>Базова вага, кг</span><input type="number" name="baseline" defaultValue={60} min={0} max={1000} step="0.5" required /></label><label className="form-field"><span>Цільова вага, кг</span><input type="number" name="targetKg" defaultValue={65} min={0.5} max={1000} step="0.5" required /></label></>}
          <label className="form-field"><span>Тривалість, днів</span><input type="number" name="days" defaultValue={7} min={1} max={30} required /></label></div><p className="form-note"><ShieldCheck size={15} /> Після прийняття правила не змінюються. Небезпечні цілі не підтримуються.</p><div className="form-actions"><button className="button button-quiet" type="button" onClick={() => setShowChallengeForm(false)}>Скасувати</button><button className="button button-primary" type="submit" disabled={hasAccount && !store.friends.some((friend) => friend.status === "accepted")}>Надіслати запрошення <ChevronRight size={16} /></button></div></form>}
      {store.challenges.length === 0 ? <div className="empty-state page-empty"><div className="empty-icon"><Trophy size={25} /></div><h2>Поки без батлів</h2><p>{hasAccount ? "Додай друга, щоб створити спільний виклик." : "Запроси друга на ціль, яку комфортно виконувати."}</p>{hasAccount ? <button className="button button-secondary" onClick={() => setView("friends")}><UsersRound size={16} /> Знайти друзів</button> : <button className="button button-secondary" onClick={loadDemo}><Sparkles size={16} /> Переглянути демо</button>}</div> : <div className="challenge-list">{store.challenges.map((challenge) => {
        const score = hasAccount ? challenge.myScore ?? 0 : challengeScore(challenge, completed);
        const remaining = Math.max(0, Math.ceil((new Date(challenge.endsAt).getTime() - Date.now()) / 86_400_000));
        const awaitingReply = challenge.status === "pending" && !challenge.pendingInvitation;
        const isCompleted = challenge.status === "completed"
          || (challenge.status === "active" && new Date(challenge.endsAt).getTime() <= Date.now());
        const statusLabel = challenge.pendingInvitation ? "Запрошення" : awaitingReply ? "Очікує відповіді" : challenge.status === "cancelled" ? "Скасований" : challenge.verificationPending ? "Перевірка результатів" : isCompleted ? "Завершений" : "Активний";
        const outcome = score === challenge.opponentScore ? "Нічия" : score > challenge.opponentScore ? "Ти попереду" : "Друг попереду";
        return <article key={challenge.id} className="panel challenge-card"><div className="challenge-card-top"><div className="challenge-type"><Trophy size={16} /> {challenge.kind === "workouts" ? "РЕГУЛЯРНІСТЬ" : "ПРОГРЕС ВПРАВИ"}{challenge.verificationStandard === "verified_only" && <span className="verification-tag">ПЕРЕВІРЕНІ</span>}</div><span className={`challenge-status ${challenge.accepted ? "status-active" : "status-pending"}`}>{statusLabel}</span></div><h2>{challenge.title}</h2><p>{challenge.description}</p><div className="challenge-meta"><span>до {formatDate(challenge.endsAt)}</span><span>{challenge.verificationPending ? "Очікуємо рішення модератора" : isCompleted ? "Підсумок" : `${remaining} дн. залишилось`}</span><span>vs @{challenge.opponent}</span></div><div className="challenge-progress-row"><div><span>Ти</span><strong>{score}%</strong></div><div className="challenge-progress"><span style={{ width: `${score}%` }} /></div></div><div className="challenge-progress-row opponent-row"><div><span>@{challenge.opponent}</span><strong>{challenge.opponentScore}%</strong></div><div className="challenge-progress opponent-progress"><span style={{ width: `${challenge.opponentScore}%` }} /></div></div>{challenge.accepted && challenge.status !== "cancelled" && <p className="challenge-outcome">{outcome} · {score}% проти {challenge.opponentScore}%</p>}<p className="challenge-score-note">{challenge.verificationStandard === "verified_only" ? "Зараховуються лише затверджені модератором одиночні спроби; батл не завершується, доки подання очікують розгляду." : challenge.kind === "workouts" ? `Ціль: ${challenge.targetWorkouts} тренувань. Бал = виконана частка цілі, максимум 100%.` : `Ціль: ${challenge.baselineKg} → ${challenge.targetKg} кг. Бали за приріст від бази, максимум 100%.`}</p><div className="challenge-card-actions">{challenge.pendingInvitation && <><button className="button button-secondary" onClick={() => respondToChallenge(challenge, "accept")}><Check size={15} /> Прийняти</button><button className="text-button" onClick={() => respondToChallenge(challenge, "reject")}>Відхилити</button></>}{awaitingReply && <span className="form-note">Очікуємо відповідь друга</span>}{!challenge.pendingInvitation && !isCompleted && challenge.status !== "cancelled" && (!hasAccount || challenge.isCreator) && <IconButton label="Скасувати батл" onClick={() => cancelChallenge(challenge)}><Trash2 size={16} /></IconButton>}{challenge.accepted && isCompleted && challenge.status !== "cancelled" && <button className="button button-secondary button-small" onClick={() => { setShareRecord(null); setShareBattle(challenge); setCaption(""); }}><Share2 size={15} /> Поділитися результатом</button>}</div></article>;
      })}</div>}
      <div className="info-strip"><ShieldCheck size={17} /><p>Результати обчислюються з журналу учасників. У демо учасники та відповіді — зразкові, а не реальні користувачі.</p></div>
    </>;
  }

  function getDemoBattleLeaderboardRows(): BattleLeaderboardEntry[] {
    const totals = new Map<string, BattleLeaderboardEntry>();
    const addResult = (id: string, username: string, displayName: string, won: boolean, tied: boolean) => {
      const row = totals.get(id) ?? {
        user_id: id,
        username,
        display_name: displayName,
        battles_count: 0,
        wins: 0,
        ties: 0,
        losses: 0,
        points: 0,
      };
      row.battles_count += 1;
      row.wins += Number(won);
      row.ties += Number(tied);
      row.losses += Number(!won && !tied);
      row.points += won ? 3 : tied ? 1 : 0;
      totals.set(id, row);
    };

    for (const challenge of store.challenges) {
      if (!challenge.accepted || challenge.status !== "completed") continue;
      const myScore = challenge.myScore ?? challengeScore(challenge, completed);
      const opponent = store.friends.find((friend) => friend.username === challenge.opponent);
      const tied = myScore === challenge.opponentScore;
      addResult("demo-current", store.profile.username, store.profile.displayName, myScore > challenge.opponentScore, tied);
      addResult(opponent?.id ?? challenge.opponent, challenge.opponent, opponent?.displayName ?? challenge.opponent, challenge.opponentScore > myScore, tied);
    }

    return [...totals.values()].sort((a, b) =>
      b.points - a.points || b.wins - a.wins || b.ties - a.ties || a.username.localeCompare(b.username),
    );
  }

  function renderLeaderboard() {
    if (leaderboardMode === "battles") {
      const rows = hasAccount ? battleLeaderboardRows : getDemoBattleLeaderboardRows();
      const currentIndex = rows.findIndex((row) => row.user_id === accountId || (!hasAccount && row.user_id === "demo-current"));
      const maxPoints = Math.max(1, ...rows.map((row) => row.points));
      return <>
        <div className="page-heading"><div><p className="eyebrow">ЗАВЕРШЕНІ БАТЛИ</p><h1>Рейтинг батлів</h1><p>3 бали за перемогу · 1 за нічию · 0 за поразку</p></div><div className="rank-badge"><span>ТВОЯ ПОЗИЦІЯ</span><strong>{currentIndex < 0 ? "—" : `#${currentIndex + 1}`}</strong></div></div>
        <div className="segmented-control leaderboard-switch" role="group" aria-label="Тип рейтингу"><button type="button" className="selected" onClick={() => setLeaderboardMode("battles")}>Батли</button><button type="button" onClick={() => setLeaderboardMode("workouts")}>Тренування</button></div>
        {hasAccount && <button className="button button-secondary button-small leaderboard-refresh" onClick={() => void refreshBattleData()} disabled={refreshingBattles}><RefreshCw size={14} /> Оновити рейтинг</button>}
        {rows.length === 0 ? <div className="empty-state small-empty"><p>Завершених батлів ще немає. Рейтинг оновиться після першого результату.</p><button className="text-button" onClick={() => setView("challenges")}>До батлів <ChevronRight size={15} /></button></div> : <div className="panel leaderboard-panel"><div className="leaderboard-legend"><span><Trophy size={15} /> Бали батлів</span><span>3 за перемогу · 1 за нічию</span></div>{rows.map((row, index) => <div className={`leader-row ${row.user_id === accountId || (!hasAccount && row.user_id === "demo-current") ? "leader-current" : ""}`} key={row.user_id}><span className="leader-rank">{String(index + 1).padStart(2, "0")}</span><div className="avatar-token">{row.display_name.slice(0, 1)}</div><div className="leader-details"><strong>{row.display_name}{(row.user_id === accountId || (!hasAccount && row.user_id === "demo-current")) && <small> · це ти</small>}</strong><span>@{row.username} · {row.wins} перемог · {row.ties} нічиїх · {row.losses} поразок</span></div><div className="leader-bar-wrap"><div className="leader-bar"><span style={{ width: `${Math.max(5, row.points / maxPoints * 100)}%` }} /></div><strong>{row.points}</strong></div></div>)}</div>}
        <div className="info-strip"><LockKeyhole size={16} /><p>Рейтинг охоплює лише завершені батли, у яких ти брав участь. Деталі приватних тренувань не розкриваються.</p></div>
      </>;
    }

    const acceptedFriends = store.friends.filter((friend) => friend.status === "accepted");
    const rows = hasAccount
      ? leaderboardRows.map((row) => ({
          username: row.username,
          name: row.display_name,
          count: row.workouts_count,
          current: row.user_id === accountId,
        }))
      : [{ username: store.profile.username, name: store.profile.displayName, count: workoutsThisWeek, current: true }, ...acceptedFriends.map((friend) => ({ username: friend.username, name: friend.displayName, count: friend.workoutsThisWeek, current: false }))];
    rows.sort((a, b) => b.count - a.count || a.username.localeCompare(b.username));
    const maxCount = Math.max(1, ...rows.map((row) => row.count));
    const currentIndex = rows.findIndex((row) => row.current);
    const tied = rows.filter((row) => row.count === workoutsThisWeek).length > 1;
    return <>
      <div className="page-heading"><div><p className="eyebrow">ДРУЖНЄ ЗМАГАННЯ</p><h1>Тижневий рейтинг</h1><p>Завершені тренування з понеділка до неділі · {new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short" }).format(new Date())}</p></div><div className="rank-badge"><span>ТВОЯ ПОЗИЦІЯ</span><strong>#{currentIndex + 1}</strong></div></div>
      <div className="segmented-control leaderboard-switch" role="group" aria-label="Тип рейтингу"><button type="button" onClick={() => setLeaderboardMode("battles")}>Батли</button><button type="button" className="selected" onClick={() => setLeaderboardMode("workouts")}>Тренування</button></div>
      {hasAccount && <button className="button button-secondary button-small leaderboard-refresh" onClick={() => void refreshBattleData()} disabled={refreshingBattles}><RefreshCw size={14} /> Оновити рейтинг батлів</button>}
      <div className="panel leaderboard-panel"><div className="leaderboard-legend"><span><Activity size={15} /> Тренувань</span><span>Нічия за однакового результату</span></div>{rows.map((row, index) => <div className={`leader-row ${row.current ? "leader-current" : ""}`} key={row.username}><span className="leader-rank">{String(index + 1).padStart(2, "0")}</span><div className="avatar-token">{row.name.slice(0, 1)}</div><div className="leader-details"><strong>{hasAccount && !row.current ? <Link href={`/users/${encodeURIComponent(row.username)}`}>{row.name}</Link> : row.name}{row.current && <small> · це ти</small>}</strong><span>@{row.username}</span></div><div className="leader-bar-wrap"><div className="leader-bar"><span style={{ width: `${Math.max(5, row.count / maxCount * 100)}%` }} /></div><strong>{row.count}</strong></div></div>)}{tied && <p className="tie-note"><Heart size={15} /> Однакова кількість тренувань — нічия, без додаткових коефіцієнтів.</p>}</div>
      {acceptedFriends.length === 0 && !hasAccount && <div className="empty-state small-empty"><p>Додай друзів, щоб відкрити рейтинг.</p><button className="text-button" onClick={() => setView("friends")}>Знайти друзів <ChevronRight size={15} /></button></div>}
      {hasAccount && rows.length <= 1 && <div className="empty-state small-empty"><p>Додай друзів, щоб побачити спільний рейтинг.</p><button className="text-button" onClick={() => setView("friends")}>Знайти друзів <ChevronRight size={15} /></button></div>}
      <div className="info-strip"><LockKeyhole size={16} /><p>Рейтинг показує лише кількість тренувань. Приватні деталі та вправи друзів не розкриваються.</p></div>
    </>;
  }

  function renderFriends() {
    const searchUsername = friendQuery.trim().replace(/^@/, "");
    const matchingPerson = DEMO_PEOPLE.find((person) => person.username.toLowerCase() === friendQuery.trim().replace(/^@/, "").toLowerCase());
    const onlineSearchProfile = onlineSearchResult?.query === searchUsername ? onlineSearchResult.profile : null;
    const onlineSearchPending = hasAccount && searchUsername.length >= 3 && onlineSearchResult?.query !== searchUsername;
    const known = store.friends.find((friend) => hasAccount
      ? friend.id === onlineSearchProfile?.id
      : friend.username === matchingPerson?.username);
    return <>
      <div className="page-heading"><div><p className="eyebrow">СПІЛЬНИЙ РИТМ</p><h1>Друзі</h1><p>Знаходь за точним ім&apos;ям користувача та тренуйся поруч.</p></div></div>
      <form className="friend-search panel" onSubmit={(event) => event.preventDefault()}><Search size={18} /><input aria-label="Пошук за іменем користувача" placeholder="Наприклад, marta.lifts" value={friendQuery} onChange={(event) => setFriendQuery(event.target.value)} /><span className="demo-search-tag">{hasAccount ? "ПОШУК GYMOS" : "ПОШУК ДЕМО"}</span></form>
      {friendQuery && <div className="panel search-result-panel">{hasAccount
        ? onlineSearchProfile ? <div className="friend-row"><div className="avatar-token">{onlineSearchProfile.display_name.slice(0, 1)}</div><div className="friend-details"><strong>{onlineSearchProfile.display_name}</strong><span>@{onlineSearchProfile.username}</span></div>{known ? <span className={`challenge-status ${known.status === "accepted" ? "status-active" : "status-pending"}`}>{known.status === "accepted" ? "Друг" : known.status === "incoming" ? "Запит тобі" : "Запит надіслано"}</span> : <button className="button button-secondary" onClick={() => addFriend({ id: onlineSearchProfile.id, username: onlineSearchProfile.username, displayName: onlineSearchProfile.display_name })}>Додати <Plus size={15} /></button>}</div>
          : <p className="search-empty">{onlineSearchPending ? "Шукаємо профіль..." : "Профіль не знайдено або він приватний. Пошук доступний лише за точним username."}</p>
        : matchingPerson ? <div className="friend-row"><div className="avatar-token">{matchingPerson.displayName.slice(0, 1)}</div><div className="friend-details"><strong>{matchingPerson.displayName}</strong><span>@{matchingPerson.username} · зразковий профіль</span></div>{known ? <span className={`challenge-status ${known.status === "accepted" ? "status-active" : "status-pending"}`}>{known.status === "accepted" ? "Друг" : known.status === "incoming" ? "Запит тобі" : "Запит надіслано"}</span> : <button className="button button-secondary" onClick={() => addFriend(matchingPerson)}>Додати <Plus size={15} /></button>}</div> : <p className="search-empty">У демо доступні точні імена з тестового списку. Зразкові профілі не є реальними користувачами.</p>}</div>}
      <section className="section-block friends-list-section"><div className="section-heading"><div><p className="eyebrow">ТВОЄ КОЛО</p><h2>Друзі та запити</h2></div><span className="count-pill">{store.friends.length}</span></div>{store.friends.length === 0 ? <div className="empty-state small-empty"><div className="empty-icon"><UsersRound size={22} /></div><h3>Поки що самостійно</h3><p>Знайди друга за username та надішли запит.</p></div> : <div className="panel friend-list">{store.friends.map((friend) => <div className="friend-row" key={friend.id}><div className="avatar-token">{friend.displayName.slice(0, 1)}</div><div className="friend-details"><strong>{hasAccount && friend.status === "accepted" ? <Link href={`/users/${encodeURIComponent(friend.username)}`}>{friend.displayName}</Link> : friend.displayName}</strong><span>@{friend.username}</span></div>{friend.status === "incoming" ? <div className="friend-row-actions"><button className="button button-secondary" onClick={() => updateFriendStatus(friend.id, "accepted")}><Check size={15} /> Прийняти</button><IconButton label="Відхилити запит" onClick={() => updateFriendStatus(friend.id, "rejected")}><X size={15} /></IconButton></div> : friend.status === "outgoing" ? <div className="friend-row-actions"><span className="challenge-status status-pending">Очікує</span><IconButton label="Скасувати запит" onClick={() => updateFriendStatus(friend.id, "outgoing")}><X size={15} /></IconButton></div> : <><span className="friend-stat"><Activity size={14} /> {hasAccount ? leaderboardRows.find((row) => row.user_id === friend.id)?.workouts_count ?? 0 : friend.workoutsThisWeek} цього тижня</span><IconButton label="Видалити друга" onClick={() => removeFriend(friend)}><X size={15} /></IconButton></>}</div>)}</div>}</section>
      <div className="info-strip"><LockKeyhole size={16} /><p>{hasAccount ? "Пошук приховує приватні профілі та не розкриває електронну пошту чи приватні тренування." : "У демо пошук і запити існують лише в цьому браузері. Зразкові профілі не є реальними користувачами."}</p></div>
    </>;
  }

  function renderProfile() {
    const thisWeek = completed.filter((workout) => isInCurrentWeek(new Date(workout.date))).length;
    return <>
      <div className="page-heading"><div><p className="eyebrow">ТВОЯ ІСТОРІЯ</p><h1>Профіль</h1><p>Зміни відображуване ім&apos;я та видимість профілю.</p></div></div>
      <div className="profile-layout"><section className="panel profile-editor"><div className="profile-avatar-large">{store.profile.displayName.slice(0, 1).toUpperCase()}</div><p className="eyebrow">ОСОБИСТІ ДАНІ</p><label className="form-field"><span>Ім&apos;я</span><input value={store.profile.displayName} maxLength={60} onChange={(event) => setStore((current) => ({ ...current, profile: { ...current.profile, displayName: event.target.value } }))} /></label><label className="form-field"><span>Username</span><div className="username-input"><span>@</span><input value={store.profile.username} maxLength={30} onChange={(event) => setStore((current) => ({ ...current, profile: { ...current.profile, username: event.target.value.toLowerCase().replace(/[^a-z0-9._]/g, "") } }))} /></div></label><label className="form-field"><span>Коротко про себе</span><textarea rows={3} maxLength={160} value={store.profile.bio} onChange={(event) => setStore((current) => ({ ...current, profile: { ...current.profile, bio: event.target.value } }))} placeholder="Твій фокус цього сезону" /></label><label className="privacy-toggle"><span><LockKeyhole size={17} /><span><strong>Приватний профіль</strong><small>Тренування не видно іншим користувачам.</small></span></span><input type="checkbox" checked={store.profile.isPrivate} onChange={(event) => setStore((current) => ({ ...current, profile: { ...current.profile, isPrivate: event.target.checked } }))} /></label><span className="autosave"><ShieldCheck size={14} /> {hasAccount ? "Зміни очікують збереження" : "Зберігається автоматично в цьому браузері"}</span>{hasAccount && <button className="button button-primary" onClick={saveProfile}><Check size={15} /> Зберегти профіль</button>}</section>
        <aside className="profile-side"><div className="panel profile-stats-panel"><p className="eyebrow">ТВОЯ СТАТИСТИКА</p><div><span>Тренувань</span><strong>{completed.length}</strong></div><div><span>Цього тижня</span><strong>{thisWeek}</strong></div><div><span>Особистих рекордів</span><strong>{records.length}</strong></div><div><span>Друзів</span><strong>{store.friends.filter((friend) => friend.status === "accepted").length}</strong></div></div><div className="panel privacy-panel"><ShieldCheck size={18} /><h3>Твій контроль</h3><p>Приватність профілю обмежує пошук і видимість. Повний журнал тренувань доступний лише власнику.</p></div>{hasAccount ? <><button className="button button-quiet clear-button" onClick={requestAccountDeletion}><Trash2 size={16} /> Запросити видалення акаунта</button><button className="button button-quiet clear-button" onClick={signOut}><LogOut size={15} /> Вийти з акаунта</button></> : <button className="button button-quiet clear-button" onClick={clearDemo}><Trash2 size={16} /> Очистити локальні дані</button>}</aside></div>
    </>;
  }

  function renderView() {
    if (view === "home") return renderHome();
    if (view === "workout") return renderWorkoutEditor();
    if (view === "progress") return renderProgress();
    if (view === "challenges") return renderChallenges();
    if (view === "leaderboard") return renderLeaderboard();
    if (view === "friends") return renderFriends();
    return renderProfile();
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === view);
  const pendingFriendRequests = store.friends.filter((friend) => friend.status === "incoming").length;
  const pendingChallengeInvites = store.challenges.filter((challenge) => challenge.pendingInvitation).length;
  const sharedBattleScore = shareBattle
    ? hasAccount ? shareBattle.myScore ?? 0 : challengeScore(shareBattle, completed)
    : 0;
  const sharedBattleOutcome = shareBattle
    ? sharedBattleScore === shareBattle.opponentScore
      ? "НІЧИЯ"
      : sharedBattleScore > shareBattle.opponentScore ? "ПЕРЕМОГА" : "ПОРАЗКА"
    : "";

  if (!ready) return <main className="app-loading"><span className="loading-mark">G</span><span>Завантажуємо твій зал...</span></main>;

  return <div className="app-shell">
    <aside className="sidebar">
      <Link className="brand-lockup" href="/"><span className="brand-symbol">G</span><span className="brand-word">GYMOS</span><span className="brand-period">.</span></Link>
      <div className="sidebar-caption">ТРЕНУВАЛЬНИЙ ПРОСТІР</div>
      <nav className="desktop-nav" aria-label="Основна навігація">{NAV_ITEMS.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${view === id ? "nav-active" : ""}`} onClick={() => setView(id)} aria-current={view === id ? "page" : undefined}><Icon size={18} /><span>{label}</span>{id === "workout" && store.draft && <span className="nav-indicator" />}</button>)}</nav>
      <nav className="desktop-nav verification-nav" aria-label="Перевірка результатів"><Link className="nav-item" href="/verification"><ShieldCheck size={18} /><span>Перевірка</span></Link><Link className="nav-item" href="/moderation/verification"><LockKeyhole size={18} /><span>Модерація</span></Link></nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-slogan"><span>TRAIN HARD.</span><span>PROVE IT.</span></div>
      <button className="profile-mini" onClick={() => setView("profile")}><span className="avatar-token mini-avatar">{store.profile.displayName.slice(0, 1).toUpperCase()}</span><span><strong>{store.profile.displayName}</strong><small>@{store.profile.username}</small></span><Settings2 size={16} /></button>
      {hasAccount ? <button className="sidebar-logout" onClick={signOut}><LogOut size={15} /> Вийти з акаунта</button> : <Link className="sidebar-logout" href="/auth"><LogOut size={15} /> Вхід / налаштування акаунта</Link>}
    </aside>
    <div className="app-main-column">
      <header className="topbar"><div className="mobile-brand"><span className="brand-symbol">G</span><strong>GYMOS<span>.</span></strong></div><div className="breadcrumbs"><span>GYMOS</span><ChevronRight size={13} /><strong>{activeNav?.label ?? "Огляд"}</strong></div><div className="topbar-actions">{demo && <span className="demo-badge"><span /> ДЕМО</span>}<button className="topbar-icon" aria-label="Відкрити запрошення" title="Друзі та батли" onClick={() => { if (pendingFriendRequests) setView("friends"); else if (pendingChallengeInvites) setView("challenges"); else notify("Нових запрошень немає."); }}><Bell size={17} />{(pendingFriendRequests + pendingChallengeInvites) > 0 && <span className="notification-dot" />}</button><button className="topbar-avatar" onClick={() => setView("profile")} aria-label="Відкрити профіль">{store.profile.displayName.slice(0, 1).toUpperCase()}</button></div></header>
      <main className="app-content"><div className="content-inner">{demo && <div className="demo-notice"><Sparkles size={15} /><span>Демо-середовище · зразкові профілі та результати · дані зберігаються лише в цьому браузері</span><button onClick={clearDemo} aria-label="Очистити демо"><X size={14} /></button></div>}{renderView()}</div></main>
      <nav className="mobile-nav" aria-label="Навігація для мобільних">{NAV_ITEMS.filter((item) => ["home", "workout", "progress", "profile"].includes(item.id)).map(({ id, label, icon: Icon }) => <button key={id} className={view === id ? "mobile-nav-active" : ""} onClick={() => id === "workout" ? beginWorkout() : setView(id)}><Icon size={19} /><span>{label}</span></button>)}<button onClick={() => setView("challenges")} className={view === "challenges" ? "mobile-nav-active" : ""}><Trophy size={19} /><span>Батли</span></button></nav>
    </div>
    {restSeconds > 0 && <div className="rest-toast"><Clock3 size={16} /><span>Відпочинок</span><strong>{String(Math.floor(restSeconds / 60)).padStart(2, "0")}:{String(restSeconds % 60).padStart(2, "0")}</strong><IconButton label="Зупинити таймер" onClick={() => setRestSeconds(0)}><X size={14} /></IconButton></div>}
    {toast && <div className="toast-message" role="status"><Check size={16} />{toast}</div>}
    {(shareRecord || shareBattle) && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setShareRecord(null); setShareBattle(null); } }}><section className="share-modal" role="dialog" aria-modal="true" aria-labelledby="share-title"><header className="modal-header"><div><p className="eyebrow">ЗБЕРЕЖИ МОМЕНТ</p><h2 id="share-title">{shareBattle ? "Результат батлу" : "Картка досягнення"}</h2></div><IconButton label="Закрити" onClick={() => { setShareRecord(null); setShareBattle(null); }}><X size={18} /></IconButton></header><div className={`achievement-card ${shareBattle ? "battle-result-card" : ""}`} ref={cardRef}><div className="achievement-topline"><span className="achievement-logo"><span className="brand-symbol">G</span> GYMOS</span><span>{demo ? "ДЕМО · ЗРАЗКОВІ ДАНІ" : shareBattle ? "РЕЗУЛЬТАТ БАТЛУ" : "ОСОБИСТИЙ РЕКОРД"}</span></div>{shareBattle ? <div className="battle-share-body"><p>@{store.profile.username} · @{shareBattle.opponent}</p><h3>{shareBattle.title}</h3><div className="battle-share-scores"><div><span>ТИ</span><strong>{sharedBattleScore}<small>%</small></strong></div><span className="battle-share-vs">VS</span><div><span>@{shareBattle.opponent}</span><strong>{shareBattle.opponentScore}<small>%</small></strong></div></div><span className="battle-share-outcome">{sharedBattleOutcome}</span><span className="battle-share-date">{formatDate(shareBattle.endsAt, { day: "numeric", month: "long", year: "numeric" })} · {shareBattle.kind === "workouts" ? `${shareBattle.targetWorkouts} тренувань` : `${shareBattle.baselineKg} → ${shareBattle.targetKg} кг`}</span></div> : shareRecord && <div className="achievement-body"><p>@{store.profile.username}</p><h3>{shareRecord.exerciseName}</h3><strong>{shareRecord.weight}<small> КГ</small></strong><span>{shareRecord.reps} повторень · {formatDate(shareRecord.date, { day: "numeric", month: "long", year: "numeric" })}</span></div>}<div className="achievement-bottom"><span>{caption.trim() || "Train hard. Prove it."}</span><span className="achievement-motif">{shareBattle ? "VS" : "PR"}<span>.</span></span></div></div><label className="form-field caption-field"><span>Короткий підпис <small>необов&apos;язково</small></span><input maxLength={70} value={caption} onChange={(event) => setCaption(event.target.value)} placeholder="Маленький крок. Великий прогрес." /></label><div className="modal-actions"><button className="button button-secondary" disabled={savingCard} onClick={() => exportCard(true)}><Share2 size={16} /> Поділитися</button><button className="button button-primary" disabled={savingCard} onClick={() => exportCard(false)}><ArrowDown size={16} /> {savingCard ? "Готуємо PNG..." : "Завантажити PNG"}</button></div><p className="share-note">Зображення можна завантажити та опублікувати самостійно. GYMOS не публікує напряму в TikTok чи Instagram.</p></section></div>}
  </div>;
}

function WorkoutRow({ workout, onDelete }: { workout: Workout; onDelete: (id: string) => void }) {
  const setCount = workout.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  return <article className="workout-row"><div className="workout-row-icon"><Dumbbell size={17} /></div><div className="workout-row-details"><strong>{workout.title}</strong><span>{formatDate(workout.date)} · {workout.exercises.length} вправ · {setCount} підходів</span></div><span className="workout-row-duration">{workout.exercises.map((exercise) => exercise.name).slice(0, 1).join("")}</span><IconButton label={`Видалити тренування ${workout.title}`} onClick={() => onDelete(workout.id)}><Trash2 size={15} /></IconButton></article>;
}

function ChallengeMini({ challenge, score, onAccept }: { challenge: UserChallenge; score: number; onAccept?: () => void }) {
  return <article className="challenge-mini"><div className="challenge-mini-top"><div className="mini-trophy"><Trophy size={16} /></div><span className={`challenge-status ${onAccept ? "status-pending" : "status-active"}`}>{onAccept ? "Запрошення" : "Активний"}</span></div><h3>{challenge.title}</h3><div className="mini-progress"><span style={{ width: `${score}%` }} /></div><div className="mini-progress-info"><span>{onAccept ? "Твій поточний прогрес" : "Твій прогрес"}</span><strong>{score}%</strong></div><p>vs @{challenge.opponent}</p>{onAccept && <button className="text-button" onClick={onAccept}><Check size={14} /> Прийняти виклик</button>}</article>;
}

function Chart({ data }: { data: Array<{ date: string; kg: number }> }) {
  return <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}><CartesianGrid stroke="#252925" vertical={false} /><XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: "#879087", fontSize: 11 }} /><YAxis domain={["dataMin - 10", "dataMax + 10"]} axisLine={false} tickLine={false} tick={{ fill: "#879087", fontSize: 11 }} width={38} /><Tooltip contentStyle={{ background: "#171b17", border: "1px solid #333b33", borderRadius: 6, color: "#f4f6f1" }} formatter={(value) => [`${value} кг`, "Найважчий підхід"]} /><Line type="monotone" dataKey="kg" stroke="#c5f36b" strokeWidth={2.5} dot={{ fill: "#c5f36b", stroke: "#101310", strokeWidth: 2, r: 4 }} activeDot={{ r: 6, fill: "#fff" }} /></LineChart></ResponsiveContainer>;
}
