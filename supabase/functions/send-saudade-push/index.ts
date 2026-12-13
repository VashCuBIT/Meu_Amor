import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Connection": "keep-alive"
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      return jsonResponse({ error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) {
      return jsonResponse({ error: "Missing authorization header" }, 401);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData?.user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const user = authData.user;
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const { data: member, error: memberError } = await adminClient
      .from("couple_members")
      .select("partner_key, display_name")
      .eq("user_id", user.id)
      .maybeSingle();

    if (memberError || !member) {
      return jsonResponse({ error: "Forbidden: not a couple member" }, 403);
    }

    let bodyJson: { ping_id?: string; test?: boolean } = {};
    try {
      bodyJson = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    let targetKey: string;
    let title: string;
    let body: string;
    let pingId: string;

    if (bodyJson.test === true) {
      targetKey = member.partner_key;
      title = "Meu Amor ♥";
      body = "Notificações ativas neste aparelho ♥";
      pingId = "test";
    } else {
      const requestedPingId = String(bodyJson.ping_id || "").trim();
      if (!requestedPingId) {
        return jsonResponse({ error: "Missing ping_id" }, 400);
      }

      const { data: ping, error: pingError } = await adminClient
        .from("affection_pings")
        .select("id, sender_user_id, sender_key, message")
        .eq("id", requestedPingId)
        .maybeSingle();

      if (pingError || !ping) {
        return jsonResponse({ error: "Ping not found" }, 404);
      }

      if (ping.sender_user_id !== user.id) {
        return jsonResponse({ error: "Forbidden: ping sender mismatch" }, 403);
      }

      const { data: mRow } = await adminClient
        .from("couple_measurements")
        .select("display_name")
        .eq("id", member.partner_key)
        .maybeSingle();

      const senderName =
        (mRow?.display_name || member.display_name || (member.partner_key === "ela" ? "Ela" : "Ele")).trim();

      targetKey = member.partner_key === "ela" ? "ele" : "ela";
      title = `${senderName} mandou carinho ♥`;
      body = (ping.message || "Tô com saudade de você ♥").trim();
      pingId = ping.id;
    }

    let vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "";
    let vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
    let vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";

    if (!vapidSubject || !vapidPublic || !vapidPrivate) {
      const { data: vapidRow, error: vapidErr } = await adminClient
        .from("web_push_vapid")
        .select("subject, public_key, private_key")
        .eq("id", 1)
        .single();

      if (vapidErr || !vapidRow) {
        return jsonResponse({ error: "VAPID configuration missing" }, 500);
      }
      vapidSubject = vapidRow.subject;
      vapidPublic = vapidRow.public_key;
      vapidPrivate = vapidRow.private_key;
    }

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

    const { data: subs, error: subsError } = await adminClient
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("partner_key", targetKey);

    if (subsError) {
      return jsonResponse({ error: "Failed to query subscriptions" }, 500);
    }

    if (!subs || subs.length === 0) {
      return jsonResponse({ ok: true, sent: 0, failed: 0, cleaned: 0, total: 0 });
    }

    const payloadStr = JSON.stringify({
      title,
      body,
      tag: "meu-amor-saudade",
      url: "./?open=saudade",
      pingId
    });

    let sent = 0;
    let failed = 0;
    let cleaned = 0;

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth }
            },
            payloadStr,
            { TTL: 86400 }
          );
          sent += 1;
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: unknown }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await adminClient.from("push_subscriptions").delete().eq("id", sub.id);
            cleaned += 1;
          } else {
            failed += 1;
          }
        }
      })
    );

    return jsonResponse({ ok: true, sent, failed, cleaned, total: subs.length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unexpected error";
    return jsonResponse({ error: msg }, 500);
  }
});
