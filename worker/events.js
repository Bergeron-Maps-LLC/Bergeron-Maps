// Stripe can deliver one event more than once, even after the Worker answered 200. The webhook asks
// here before it acts and records the event after its emails went out, so a repeat sends no second
// inbox email or buyer reminder, while a failed attempt is still retried. The ids live in the
// stripe_events table (migration 20261228000000), reached with the service role key.
import { serviceHeaders } from './shared.js';

/** Calls one of the two stripe_events functions; null when the database isn't set up (local development, the tests). */
async function callEvents(env, send, fn, id) {
  if (typeof id !== 'string' || !id || !(env.SUPABASE_SERVICE_ROLE_KEY || '').trim() || !env.SUPABASE_URL) return null;
  return send(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: serviceHeaders(env), body: JSON.stringify({ p_id: id }),
  });
}

/**
 * Has this event already been handled? When the database can't be asked it answers no: a repeated
 * email costs less than a lost order notice.
 */
export async function eventHandled(env, send, id) {
  try {
    const res = await callEvents(env, send, 'stripe_event_handled', id);
    return !!res?.ok && (await res.json()) === true;
  } catch (e) {
    console.error('Stripe event check failed', e.message);
    return false;
  }
}

/** Records a handled event. A failure only means a repeat could email again, so it is logged, not raised. */
export async function markEventHandled(env, send, id) {
  try {
    const res = await callEvents(env, send, 'mark_stripe_event_handled', id);
    if (res && !res.ok) console.error('Stripe event mark failed', res.status);
  } catch (e) {
    console.error('Stripe event mark failed', e.message);
  }
}
