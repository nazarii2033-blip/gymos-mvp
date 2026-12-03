import { describe, expect, it } from "vitest";
import {
  challengeScore,
  challengeWinners,
  detectPersonalRecords,
  workoutSchema,
  type Workout,
} from "./domain";

const workouts: Workout[] = [
  {
    id: "w1",
    title: "Силове",
    date: "2026-10-19T10:00:00.000Z",
    completed: true,
    exercises: [
      {
        id: "e1",
        exerciseId: "bench",
        name: "Жим лежачи",
        bodyweight: false,
        sets: [{ id: "s1", weight: 80, reps: 5 }],
      },
    ],
  },
  {
    id: "w2",
    title: "Чернетка",
    date: "2026-10-19T12:00:00.000Z",
    completed: false,
    exercises: [
      {
        id: "e2",
        exerciseId: "bench",
        name: "Жим лежачи",
        bodyweight: false,
        sets: [{ id: "s2", weight: 100, reps: 1 }],
      },
    ],
  },
];

describe("workout and challenge rules", () => {
  it("detects the heaviest logged completed set, not an unfinished draft", () => {
    expect(detectPersonalRecords(workouts)).toEqual([
      {
        exerciseId: "bench",
        exerciseName: "Жим лежачи",
        weight: 80,
        reps: 5,
        date: "2026-10-19T10:00:00.000Z",
      },
    ]);
  });

  it("rejects invalid repetitions and loads", () => {
    expect(
      workoutSchema.safeParse({
        ...workouts[0],
        exercises: [{ ...workouts[0].exercises[0], sets: [{ id: "x", weight: -1, reps: 1.5 }] }],
      }).success,
    ).toBe(false);
  });

  it("scores workout targets as capped completion percentages", () => {
    expect(
      challengeScore(
        {
          id: "c1",
          kind: "workouts",
          title: "Чотири тренування",
          startsAt: "2026-10-01T00:00:00.000Z",
          endsAt: "2026-10-31T23:59:59.000Z",
          targetWorkouts: 4,
        },
        workouts,
        new Date("2026-10-20T00:00:00.000Z"),
      ),
    ).toBe(25);
  });

  it("scores exercise improvement and preserves tied winners", () => {
    const challenge = {
      id: "c2",
      kind: "exercise" as const,
      title: "Жим",
      startsAt: "2026-10-01T00:00:00.000Z",
      endsAt: "2026-10-31T23:59:59.000Z",
      exerciseId: "bench",
      baselineKg: 60,
      targetKg: 100,
    };
    expect(challengeScore(challenge, workouts, new Date("2026-10-20T00:00:00.000Z"))).toBe(50);
    expect(challengeWinners([{ username: "ira", score: 50 }, { username: "maks", score: 50 }])).toEqual([
      "ira",
      "maks",
    ]);
  });
});
