import type { Challenge, Workout } from "./domain";

export type Profile = {
  displayName: string;
  username: string;
  bio: string;
  isPrivate: boolean;
};

export type Friend = {
  id: string;
  username: string;
  displayName: string;
  workoutsThisWeek: number;
  status: "accepted" | "outgoing" | "incoming";
  requestId?: string;
};

export type UserChallenge = Challenge & {
  description: string;
  opponent: string;
  myScore?: number;
  opponentScore: number;
  accepted: boolean;
  pendingInvitation?: boolean;
  isCreator?: boolean;
  status?: "pending" | "active" | "completed" | "cancelled";
  verificationPending?: boolean;
};

export type AppStore = {
  profile: Profile;
  workouts: Workout[];
  draft: Workout | null;
  friends: Friend[];
  challenges: UserChallenge[];
};

export const emptyStore = (): AppStore => ({
  profile: {
    displayName: "Атлет",
    username: "athlete",
    bio: "",
    isPrivate: true,
  },
  workouts: [],
  draft: null,
  friends: [],
  challenges: [],
});

export function createDemoStore(): AppStore {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const workout = (
    id: string,
    title: string,
    days: number,
    entries: Array<[string, string, number, number, boolean]>,
  ): Workout => ({
    id,
    title,
    date: daysAgo(days),
    completed: true,
    exercises: entries.map(([exerciseId, name, weight, reps, bodyweight], index) => ({
      id: `${id}-e${index}`,
      exerciseId,
      name,
      bodyweight,
      sets: [1, 2, 3].map((set) => ({
        id: `${id}-e${index}-s${set}`,
        weight: bodyweight ? 0 : weight - (set - 1) * 2.5,
        reps: Math.max(1, reps - (set - 1)),
        rpe: set === 3 ? 8 : null,
      })),
    })),
  });

  return {
    profile: {
      displayName: "Олексій",
      username: "oleksiy.strength",
      bio: "Сила починається з дисципліни.",
      isPrivate: false,
    },
    workouts: [
      workout("demo-1", "Верх тіла · сила", 0, [
        ["bench", "Жим штанги лежачи", 82.5, 6, false],
        ["row", "Тяга штанги в нахилі", 65, 8, false],
        ["pullup", "Підтягування", 0, 8, true],
      ]),
      workout("demo-2", "Ноги · об'єм", 2, [
        ["squat", "Присідання зі штангою", 112.5, 5, false],
        ["legpress", "Жим ногами", 180, 10, false],
      ]),
      workout("demo-3", "Тяга · техніка", 5, [
        ["deadlift", "Станова тяга", 145, 4, false],
        ["ohp", "Жим штанги стоячи", 45, 8, false],
      ]),
    ],
    draft: null,
    friends: [
      { id: "friend-1", username: "marta.lifts", displayName: "Марта", workoutsThisWeek: 4, status: "accepted" },
      { id: "friend-2", username: "danylo.iron", displayName: "Данило", workoutsThisWeek: 3, status: "accepted" },
      { id: "friend-3", username: "ira.power", displayName: "Ірина", workoutsThisWeek: 2, status: "incoming" },
    ],
    challenges: [
      {
        id: "challenge-1",
        kind: "workouts",
        title: "Чотири тренування за тиждень",
        description: "Регулярність перемагає настрій.",
        startsAt: daysAgo(3),
        endsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
        targetWorkouts: 4,
        opponent: "marta.lifts",
        opponentScore: 50,
        accepted: true,
        status: "active",
      },
      {
        id: "challenge-2",
        kind: "exercise",
        title: "Плюс 5 кг у присіданні",
        description: "Порівнюємо прогрес із власною базою.",
        startsAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 12 * 86_400_000).toISOString(),
        exerciseId: "squat",
        baselineKg: 105,
        targetKg: 110,
        opponent: "danylo.iron",
        opponentScore: 40,
        accepted: true,
        status: "active",
      },
      {
        id: "challenge-4",
        kind: "workouts",
        title: "Першість тижня",
        description: "Завершений батл · два учасники.",
        startsAt: daysAgo(8),
        endsAt: daysAgo(1),
        targetWorkouts: 1,
        opponent: "marta.lifts",
        opponentScore: 50,
        accepted: true,
        status: "completed",
      },
      {
        id: "challenge-3",
        kind: "workouts",
        title: "Три тренування до неділі",
        description: "Запрошення від зразкового профілю.",
        startsAt: daysAgo(0),
        endsAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
        targetWorkouts: 3,
        opponent: "ira.power",
        opponentScore: 0,
        accepted: false,
        pendingInvitation: true,
        isCreator: false,
        status: "pending",
      },
    ],
  };
}

export const EXERCISES = [
  { id: "bench", name: "Жим штанги лежачи", muscle: "Груди", bodyweight: false },
  { id: "squat", name: "Присідання зі штангою", muscle: "Ноги", bodyweight: false },
  { id: "deadlift", name: "Станова тяга", muscle: "Спина", bodyweight: false },
  { id: "ohp", name: "Жим штанги стоячи", muscle: "Плечі", bodyweight: false },
  { id: "pullup", name: "Підтягування", muscle: "Спина", bodyweight: true },
  { id: "row", name: "Тяга штанги в нахилі", muscle: "Спина", bodyweight: false },
  { id: "curl", name: "Згинання рук з гантелями", muscle: "Біцепс", bodyweight: false },
  { id: "legpress", name: "Жим ногами", muscle: "Ноги", bodyweight: false },
];

export const DEMO_PEOPLE = [
  { username: "marta.lifts", displayName: "Марта" },
  { username: "danylo.iron", displayName: "Данило" },
  { username: "ira.power", displayName: "Ірина" },
  { username: "andrii.rep", displayName: "Андрій" },
];
