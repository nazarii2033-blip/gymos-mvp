import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const { error } = await supabase.from("account_deletion_requests").insert({ user_id: user.id });
  if (error?.code === "23505") return NextResponse.json({ requested: true, alreadyPending: true });
  if (error) return NextResponse.json({ error: "Не вдалося зареєструвати запит на видалення." }, { status: 500 });
  return NextResponse.json({ requested: true }, { status: 201 });
}
