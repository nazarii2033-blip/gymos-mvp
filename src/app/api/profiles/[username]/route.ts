import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const usernameSchema = z.string().regex(/^[a-z0-9._]{3,30}$/);

export async function GET(request: NextRequest, context: { params: Promise<{ username: string }> }) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const { username } = await context.params;
  const parsed = usernameSchema.safeParse(decodeURIComponent(username).toLowerCase());
  if (!parsed.success) return NextResponse.json({ error: "Профіль не знайдено." }, { status: 404 });
  const { data, error } = await supabase.rpc("public_profile_summary", { profile_username: parsed.data });
  if (error) return NextResponse.json({ error: "Не вдалося завантажити профіль." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Профіль приватний або недоступний." }, { status: 404 });
  return NextResponse.json({ summary: data });
}

export async function POST(request: NextRequest, context: { params: Promise<{ username: string }> }) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const { username } = await context.params;
  const parsed = usernameSchema.safeParse(decodeURIComponent(username).toLowerCase());
  if (!parsed.success) return NextResponse.json({ error: "Профіль не знайдено." }, { status: 404 });
  const { error } = await supabase.rpc("block_profile", { profile_username: parsed.data });
  if (error) return NextResponse.json({ error: "Не вдалося заблокувати профіль." }, { status: 400 });
  return NextResponse.json({ blocked: true });
}
