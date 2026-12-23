import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { setWhatsapp, whatsappEnabled } from "@/lib/services/whatsapp";
import { redirect } from "next/navigation";

async function change(data: FormData) {
  "use server";
  const me = await currentUser();
  if (!me) redirect("/signin");
  const ok = await setWhatsapp(me.id, data.get("action") === "stop" ? null : String(data.get("phone") ?? ""));
  redirect(ok ? "/account#whatsapp" : "/account?wa=error#whatsapp");
}
export async function WhatsApp({ userId, error }: { userId: string; error: boolean }) {
  const pref = await db.whatsAppPreference.findUnique({ where: { userId }, select: { consentedAt: true } });
  return (
    <section className="guide" id="whatsapp">
      <h2>WhatsApp alerts</h2>
      <p>
        Receive daily counts of upcoming deadlines, bill updates and proposal decisions. We encrypt your registered
        number and share it and the counts with Meta for delivery. Stop here to delete the saved number.
      </p>
      {!whatsappEnabled() && <p>Delivery is unavailable in this environment.</p>}
      {error && <p role="alert">Could not subscribe. Check your registered number and try again.</p>}
      <form action={change}>
        {pref ? (
          <button className="btn" name="action" value="stop">
            Stop WhatsApp alerts
          </button>
        ) : (
          whatsappEnabled() && (
            <>
              <input required type="tel" name="phone" aria-label="Registered phone" placeholder="Registered phone" />
              <button className="btn primary">Agree and subscribe</button>
            </>
          )
        )}
      </form>
    </section>
  );
}
