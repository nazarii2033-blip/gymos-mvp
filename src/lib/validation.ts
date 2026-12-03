import { z } from "zod";

const challengeBase = z.object({
  title: z.string().trim().min(3).max(80),
  description: z.string().trim().max(280).default(""),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  opponentId: z.string().uuid(),
  verificationStandard: z.enum(["casual", "verified_only"]).default("casual"),
}).refine((value) => {
  const duration = new Date(value.endsAt).getTime() - new Date(value.startsAt).getTime();
  return duration > 0 && duration <= 31 * 24 * 60 * 60 * 1000;
}, { message: "Тривалість виклику має бути від 1 до 31 дня." });

export const challengeInputSchema = z.discriminatedUnion("kind", [
  challengeBase.extend({
    kind: z.literal("workouts"),
    targetWorkouts: z.number().int().min(1).max(30),
  }),
  challengeBase.extend({
    kind: z.literal("exercise"),
    exerciseId: z.string().min(2).max(50),
    baselineKg: z.number().min(0).max(1000),
    targetKg: z.number().min(0).max(1000),
  }).refine((value) => value.targetKg > value.baselineKg, {
    message: "Цільова вага має бути більшою за базову.",
  }),
]).refine((value) => value.verificationStandard !== "verified_only" || value.kind === "exercise", {
  message: "Перевірений батл має стосуватися силової вправи.",
});

export const friendRequestSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._]{3,30}$/),
});

export const friendResponseSchema = z.object({
  requestId: z.string().uuid(),
  action: z.enum(["accept", "reject"]),
});

export const challengeResponseSchema = z.object({
  challengeId: z.string().uuid(),
  action: z.enum(["accept", "reject"]),
});
