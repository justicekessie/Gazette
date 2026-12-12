/**
 * Ghana Card verification.
 *
 * Production must call the National Identification Authority through an approved
 * verification service (card lookup + facial liveness match) and send the OTP through
 * an SMS gateway. That integration needs a contract with NIA, so only the interface and
 * a mock are implemented here. Select with IDENTITY_PROVIDER.
 */
import { REGIONS, type Region } from "../domain";

export const GHANA_CARD_RE = /^GHA-\d{9}-\d$/;

export interface CardRecord {
  region: Region;
  fullName: string | null;
}

export interface IdentityProvider {
  readonly name: string;
  /** Look up a card. Returns null if NIA has no such card. */
  lookupCard(pin: string): Promise<CardRecord | null>;
  /** Deliver the one-time code to the phone. */
  sendOtp(phone: string, code: string): Promise<void>;
  /** True when codes are not really sent (development). */
  readonly exposesCodes: boolean;
}

/** Deterministic mock: any well-formed card exists except GHA-999999999-9. Region derives from the digits. */
export class MockIdentityProvider implements IdentityProvider {
  readonly name = "mock";
  readonly exposesCodes = true;
  async lookupCard(pin: string): Promise<CardRecord | null> {
    if (!GHANA_CARD_RE.test(pin) || pin === "GHA-999999999-9") return null;
    const digits = pin.replace(/\D/g, "");
    const n = [...digits].reduce((s, d) => s + Number(d), 0);
    return { region: REGIONS[n % REGIONS.length], fullName: null };
  }
  async sendOtp(_phone: string, code: string): Promise<void> {
    if (process.env.NODE_ENV !== "test") console.info(`[mock identity] OTP code: ${code}`);
  }
}

export function identityProvider(): IdentityProvider {
  const name = process.env.IDENTITY_PROVIDER ?? "mock";
  if (name === "mock") {
    if (process.env.NODE_ENV === "production" && process.env.DEMO_MODE !== "true")
      throw new Error("The mock identity provider cannot run in production outside demo mode");
    return new MockIdentityProvider();
  }
  throw new Error(`Identity provider "${name}" is not implemented`);
}

export function normaliseCard(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 10);
  return d.length === 10 ? `GHA-${d.slice(0, 9)}-${d.slice(9)}` : input.trim().toUpperCase();
}

export function normalisePhone(input: string): string | null {
  let d = input.replace(/\D/g, "");
  if (d.startsWith("233")) d = "0" + d.slice(3);
  return /^0\d{9}$/.test(d) ? d : null;
}
