import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const profileSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._]{3,30}$/),
  displayName: z.string().trim().min(2).max(60),
  bio: z.string().max(160),
  isPrivate: z.boolean(),
});

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const { data, error } = await supabase.from("profiles")
    .select("id,username,display_name,bio,avatar_url,is_private")
    .eq("id", user.id).single();
  if (error) return NextResponse.json({ error: "Не вдалося завантажити профіль." }, { status: 500 });
  return NextResponse.json({ profile: data });
}

export async function PATCH(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некоректний запит." }, { status: 400 }); }
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Перевір ім'я, username та опис профілю." }, { status: 400 });

  const { data, error } = await supabase.from("profiles").update({
    username: parsed.data.username,
    display_name: parsed.data.displayName,
    bio: parsed.data.bio,
    is_private: parsed.data.isPrivate,
  }).eq("id", user.id).select("id,username,display_name,bio,is_private").single();
  if (error?.code === "23505") return NextResponse.json({ error: "Цей username уже зайнятий." }, { status: 409 });
  if (error) return NextResponse.json({ error: "Не вдалося зберегти профіль." }, { status: 400 });
  return NextResponse.json({ profile: data });
}
