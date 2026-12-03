import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { friendRequestSchema, friendResponseSchema } from "@/lib/validation";

async function requireUser() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, userId: null };
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

export async function GET(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });

  const username = new URL(request.url).searchParams.get("username");
  if (username) {
    const parsed = friendRequestSchema.safeParse({ username });
    if (!parsed.success) return NextResponse.json({ error: "Перевір username." }, { status: 400 });
    const { data, error } = await supabase.rpc("search_profiles_by_username", { p_username: parsed.data.username });
    if (error) return NextResponse.json({ error: "Не вдалося виконати пошук." }, { status: 500 });
    const profile = data?.[0];
    if (!profile || profile.id === userId) return NextResponse.json({ error: "Профіль не знайдено або він приватний." }, { status: 404 });
    return NextResponse.json({ profile });
  }

  const [{ data: friendships, error: friendshipError }, { data: requests, error: requestError }] = await Promise.all([
    supabase.from("friendships").select("user_low,user_high").or(`user_low.eq.${userId},user_high.eq.${userId}`).limit(100),
    supabase.from("friend_requests").select("id,sender_id,receiver_id,status,created_at").or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).eq("status", "pending").order("created_at", { ascending: false }).limit(100),
  ]);
  if (friendshipError || requestError) return NextResponse.json({ error: "Не вдалося завантажити друзів." }, { status: 500 });

  const ids = new Set<string>();
  for (const relation of friendships ?? []) ids.add(relation.user_low === userId ? relation.user_high : relation.user_low);
  for (const request of requests ?? []) ids.add(request.sender_id === userId ? request.receiver_id : request.sender_id);
  const { data: directory, error: profileError } = ids.size
    ? await supabase.rpc("friend_directory")
    : { data: [], error: null };
  if (profileError) return NextResponse.json({ error: "Не вдалося завантажити профілі." }, { status: 500 });

  const directoryProfiles = (directory ?? []) as Array<{ id: string; username: string; display_name: string }>;
  const profileMap = new Map(directoryProfiles.filter((profile) => ids.has(profile.id)).map((profile) => [profile.id, profile]));
  const friends = (friendships ?? []).flatMap((relation) => {
    const profileId = relation.user_low === userId ? relation.user_high : relation.user_low;
    const profile = profileMap.get(profileId);
    return profile ? [{ ...profile, status: "accepted" as const }] : [];
  });
  const pending = (requests ?? []).flatMap((request) => {
    const profileId = request.sender_id === userId ? request.receiver_id : request.sender_id;
    const profile = profileMap.get(profileId);
    return profile ? [{
      ...profile,
      requestId: request.id,
      status: request.sender_id === userId ? "outgoing" as const : "incoming" as const,
    }] : [];
  });
  return NextResponse.json({ friends: [...friends, ...pending] });
}

export async function POST(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некоректний запит." }, { status: 400 }); }
  const parsed = friendRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Перевір username: від 3 до 30 латинських символів, цифр, крапок або підкреслень." }, { status: 400 });

  const { data: matching, error: profileError } = await supabase.rpc("search_profiles_by_username", { p_username: parsed.data.username });
  if (profileError) return NextResponse.json({ error: "Не вдалося знайти профіль." }, { status: 500 });
  const profile = matching?.[0];
  if (!profile || profile.id === userId) return NextResponse.json({ error: "Профіль не знайдено." }, { status: 404 });
  const [userLow, userHigh] = userId < profile.id ? [userId, profile.id] : [profile.id, userId];
  const { data: friendship, error: friendshipError } = await supabase.from("friendships")
    .select("user_low").eq("user_low", userLow).eq("user_high", userHigh).maybeSingle();
  if (friendshipError) return NextResponse.json({ error: "Не вдалося перевірити дружбу." }, { status: 500 });
  if (friendship) return NextResponse.json({ error: "Ви вже друзі." }, { status: 409 });
  const { data: requestRow, error } = await supabase.from("friend_requests")
    .insert({ sender_id: userId, receiver_id: profile.id }).select("id").single();
  if (error?.code === "23505") return NextResponse.json({ error: "Запит уже існує або ви вже друзі." }, { status: 409 });
  if (error) return NextResponse.json({ error: "Не вдалося надіслати запит. Перевір, чи профіль дозволяє пошук." }, { status: 400 });
  return NextResponse.json({ sent: true, requestId: requestRow.id }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Некоректний запит." }, { status: 400 }); }
  const parsed = friendResponseSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Некоректна відповідь на запит." }, { status: 400 });

  if (parsed.data.action === "accept") {
    const { error } = await supabase.rpc("accept_friend_request", { request_id: parsed.data.requestId });
    if (error) return NextResponse.json({ error: "Запит не знайдено або його вже опрацьовано." }, { status: 409 });
  } else {
    const { data, error } = await supabase.from("friend_requests").update({ status: "rejected" }).eq("id", parsed.data.requestId).eq("receiver_id", userId).eq("status", "pending").select("id").maybeSingle();
    if (error || !data) return NextResponse.json({ error: "Запит не знайдено або його вже опрацьовано." }, { status: 409 });
  }
  return NextResponse.json({ updated: true });
}

export async function DELETE(request: Request) {
  const { supabase, userId } = await requireUser();
  if (!supabase) return NextResponse.json({ error: "Supabase не налаштовано." }, { status: 503 });
  if (!userId) return NextResponse.json({ error: "Потрібен вхід." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  const friendId = new URL(request.url).searchParams.get("friendId");
  if (id) {
    const { error } = await supabase.from("friend_requests").delete().eq("id", id).eq("sender_id", userId).eq("status", "pending");
    if (error) return NextResponse.json({ error: "Не вдалося скасувати запит." }, { status: 400 });
    return NextResponse.json({ cancelled: true });
  }
  if (friendId) {
    const { error } = await supabase.from("friendships").delete().or(`and(user_low.eq.${userId},user_high.eq.${friendId}),and(user_low.eq.${friendId},user_high.eq.${userId})`);
    if (error) return NextResponse.json({ error: "Не вдалося видалити дружбу." }, { status: 400 });
    return NextResponse.json({ removed: true });
  }
  return NextResponse.json({ error: "Не вказано запит або друга." }, { status: 400 });
}
