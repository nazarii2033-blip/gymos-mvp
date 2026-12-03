import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const type = new URL(request.url).searchParams.get("type");
  if (type && type !== "workouts" && type !== "battles") {
    return NextResponse.json({ error: "Невідомий тип рейтингу." }, { status: 400 });
  }
  const { data, error } = type === "battles"
    ? await supabase.rpc("battle_leaderboard")
    : await supabase.rpc("friends_weekly_leaderboard");
  if (error) return NextResponse.json({ error: "Не вдалося завантажити рейтинг." }, { status: 500 });
  return NextResponse.json({ rows: data ?? [] });
}
