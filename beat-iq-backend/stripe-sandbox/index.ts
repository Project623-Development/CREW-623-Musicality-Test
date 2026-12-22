import Stripe from "npm:stripe@23.2.0";

const plans = new Map([
  ["price_1UpJfuDgVdv3f6WX4X2YGeTj", "individual"],
  ["price_1UpJgiDgVdv3f6WX6zUOv6VF", "family"],
  ["price_1UpJhUDgVdv3f6WXmov4EFup", "studio"],
]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const cryptoProvider = Stripe.createSubtleCryptoProvider();

function subscriptionId(event: Stripe.Event): string | undefined {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      if (session.mode === "subscription" && session.payment_status === "paid") {
        return typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      }
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return event.data.object.id;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const subscription = event.data.object.parent?.subscription_details?.subscription;
      return typeof subscription === "string" ? subscription : subscription?.id;
    }
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  const apiKey = Deno.env.get("BEAT_IQ_STRIPE_SANDBOX_KEY");
  const signingSecret = Deno.env.get("BEAT_IQ_STRIPE_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!apiKey?.startsWith("rk_test_") || !signingSecret || !supabaseUrl || !serviceKey) {
    return new Response("Sandbox webhook setup incomplete", { status: 503 });
  }

  const stripe = new Stripe(apiKey);
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await request.text(), signature, signingSecret, undefined, cryptoProvider,
    );
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  if (event.livemode) return new Response("Sandbox events only", { status: 400 });
  const id = subscriptionId(event);
  if (!id) return new Response(null, { status: 204 });

  try {
    const snapshotStarted = new Date().toISOString();
    const subscription = await stripe.subscriptions.retrieve(id);
    const userId = subscription.metadata.beat_iq_user_id;
    const item = subscription.items.data[0];
    const plan = item && plans.get(item.price.id);

    // Only the server-created checkout may assign this account metadata.
    if (subscription.livemode || !userId || !uuid.test(userId) || !plan ||
        subscription.items.has_more || subscription.items.data.length !== 1 ||
        item.quantity !== 1) return new Response(null, { status: 204 });

    const response = await fetch(new URL("/rest/v1/rpc/beat_iq_sync_sandbox_subscription", supabaseUrl), {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        subscription_id: id,
        member_id: userId,
        member_plan: plan,
        subscription_status: subscription.status,
        period_end: new Date(item.current_period_end * 1000).toISOString(),
        snapshot_started: snapshotStarted,
      }),
    });
    if (!response.ok) throw new Error("Subscription sync failed");
    return new Response(null, { status: 204 });
  } catch {
    console.error("Beat IQ sandbox subscription sync failed");
    return new Response("Subscription sync failed", { status: 502 });
  }
});
