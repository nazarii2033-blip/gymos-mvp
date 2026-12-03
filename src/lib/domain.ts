import { z } from "zod";

export const setSchema = z.object({
  id: z.string().min(1),
  weight: z.number().min(0).max(1000),
  reps: z.number().int().min(1).max(1000),
  rpe: z.number().min(1).max(10).nullable().optional(),
});

export const exerciseLogSchema = z.object({
  id: z.string().min(1),
  exerciseId: z.string().min(1),
  name: z.string().min(1).max(100),
  bodyweight: z.boolean(),
  sets: z.array(setSchema).min(1).max(30),
});

export const workoutSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(100),
  date: z.string().datetime(),
  completed: z.boolean(),
  exercises: z.array(exerciseLogSchema).min(1).max(40),
});

export type WorkoutSet = z.infer<typeof setSchema>;
export type ExerciseLog = z.infer<typeof exerciseLogSchema>;
export type Workout = z.infer<typeof workoutSchema>;

export type PersonalRecord = {
  exerciseId: string;
  exerciseName: string;
  weight: number;
  reps: number;
  date: string;
};

export function detectPersonalRecords(workouts: Workout[]): PersonalRecord[] {
  const records = new Map<string, PersonalRecord>();

  for (const workout of workouts) {
    if (!workout.completed) continue;
    for (const exercise of workout.exercises) {
      if (exercise.bodyweight) continue;
      for (const set of exercise.sets) {
        const current = records.get(exercise.exerciseId);
        if (!current || set.weight > current.weight) {
          records.set(exercise.exerciseId, {
            exerciseId: exercise.exerciseId,
            exerciseName: exercise.name,
            weight: set.weight,
            reps: set.reps,
            date: workout.date,
          });
        }
      }
    }
  }

  return Array.from(records.values()).sort((a, b) => b.weight - a.weight);
}

export type Challenge = {
  id: string;
  kind: "workouts" | "exercise";
  verificationStandard?: "casual" | "verified_only";
  title: string;
  startsAt: string;
  endsAt: string;
  targetWorkouts?: number;
  exerciseId?: string;
  baselineKg?: number;
  targetKg?: number;
};

export function challengeScore(
  challenge: Challenge,
  workouts: Workout[],
  now = new Date(),
): number {
  if (now < new Date(challenge.startsAt)) return 0;
  const eligible = workouts.filter(
    (workout) =>
      workout.completed &&
      new Date(workout.date) >= new Date(challenge.startsAt) &&
      new Date(workout.date) <= new Date(challenge.endsAt),
  );

  if (challenge.kind === "workouts") {
    const target = challenge.targetWorkouts ?? 1;
    return Math.min(100, Math.round((eligible.length / target) * 100));
  }

  const baseline = challenge.baselineKg ?? 0;
  const target = challenge.targetKg ?? baseline + 1;
  const best = eligible
    .flatMap((workout) => workout.exercises)
    .filter((exercise) => exercise.exerciseId === challenge.exerciseId)
    .flatMap((exercise) => exercise.sets.map((set) => set.weight))
    .reduce((highest, weight) => Math.max(highest, weight), baseline);

  return Math.min(100, Math.max(0, Math.round(((best - baseline) / (target - baseline)) * 100)));
}

export function challengeWinners(scores: Array<{ username: string; score: number }>): string[] {
  if (scores.length === 0) return [];
  const highest = Math.max(...scores.map(({ score }) => score));
  return scores.filter(({ score }) => score === highest).map(({ username }) => username);
}

export function isInCurrentWeek(date: Date, now = new Date()): boolean {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const weekday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - weekday);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return date >= start && date < end;
}
