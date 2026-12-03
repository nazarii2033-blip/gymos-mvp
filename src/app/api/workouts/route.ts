import { NextResponse } from "next/server";
import { workoutSchema } from "@/lib/domain";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  const { data, error } = await supabase
    .from("workouts")
    .select("id,title,workout_date,completed,workout_exercises(id,exercise_id,exercise_name,bodyweight,sort_order,workout_sets(id,weight_kg,reps,rpe,set_number))")
    .order("workout_date", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: "Не вдалося завантажити тренування." }, { status: 500 });

  const workouts = (data ?? []).map((workout) => ({
    id: workout.id,
    title: workout.title,
    date: workout.workout_date,
    completed: workout.completed,
    exercises: (workout.workout_exercises ?? []).sort((a, b) => a.sort_order - b.sort_order).map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exercise_id,
      name: exercise.exercise_name,
      bodyweight: exercise.bodyweight,
      sets: (exercise.workout_sets ?? []).sort((a, b) => a.set_number - b.set_number).map((set) => ({
        id: set.id,
        weight: Number(set.weight_kg),
        reps: set.reps,
        rpe: set.rpe === null ? null : Number(set.rpe),
      })),
    })),
  }));

  return NextResponse.json({ workouts });
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Некоректний формат запиту." }, { status: 400 });
  }
  const parsed = workoutSchema.safeParse(body);
  if (!parsed.success || !parsed.data.completed) {
    return NextResponse.json({ error: "Перевір дані завершеного тренування." }, { status: 400 });
  }

  const workout = parsed.data;
  const { error } = await supabase.rpc("save_workout", {
    workout_payload: {
      id: workout.id,
      title: workout.title,
      workout_date: workout.date,
      exercises: workout.exercises.map((exercise, sortOrder) => ({
        id: exercise.id,
        exercise_id: exercise.exerciseId,
        exercise_name: exercise.name,
        bodyweight: exercise.bodyweight,
        sort_order: sortOrder,
        sets: exercise.sets.map((set, index) => ({
          id: set.id,
          weight_kg: set.weight,
          reps: set.reps,
          rpe: set.rpe ?? null,
          set_number: index + 1,
        })),
      })),
    },
  });
  if (error) return NextResponse.json({ error: "Не вдалося зберегти тренування в акаунті." }, { status: 500 });
  return NextResponse.json({ saved: true }, { status: 201 });
}

export async function DELETE(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Не вказано тренування." }, { status: 400 });
  const { error } = await supabase.from("workouts").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Не вдалося видалити тренування." }, { status: 500 });
  return NextResponse.json({ deleted: true });
}
