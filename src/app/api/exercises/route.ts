import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { EXERCISES } from "@/lib/demo";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  await cookies();
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      exercises: EXERCISES.map(({ id, name, muscle, bodyweight }) => ({
        id, name_uk: name, muscle_group: muscle, bodyweight,
      })),
    });
  }
  const { data, error } = await supabase.from("exercises")
    .select("id,name_uk,muscle_group,bodyweight")
    .order("name_uk", { ascending: true });
  if (error) return NextResponse.json({ error: "Не вдалося завантажити каталог вправ." }, { status: 500 });
  return NextResponse.json({ exercises: data ?? [] });
}
