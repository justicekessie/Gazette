/**
 * Ghana Card verification.
 *
 * Production must call the National Identification Authority through an approved
 * verification service (card lookup + facial liveness match) and send the OTP through
 * an SMS gateway. That integration needs a contract with NIA, and a compatible gateway. Select with IDENTITY_PROVIDER.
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
  lookupCard(pin: string, phone?:string): Promise<CardRecord | null>;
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
  if (name === "gateway") return new Gateway();
  if (name === "mock") {
    if (process.env.NODE_ENV === "production" && process.env.DEMO_MODE !== "true")
      throw new Error("The mock identity provider cannot run in production outside demo mode");
    return new MockIdentityProvider();
  }
  throw new Error(`Identity provider "${name}" is not implemented`);
}

/** Whether identity checks can run here at all (the mock is refused in production outside demo mode). */
export function identityAvailable(): boolean {
  try {
    if (identityProvider().name !== "gateway") return true;
    return !!process.env.IDENTITY_GATEWAY_TOKEN && new URL(process.env.IDENTITY_GATEWAY_URL ?? "").protocol === "https:";
  } catch {
    return false;
  }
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

class Gateway implements IdentityProvider {
  readonly name="gateway";
  readonly exposesCodes=false;
  private async post(path:string,body:object){
    const url=new URL(path,process.env.IDENTITY_GATEWAY_URL);
    const token=process.env.IDENTITY_GATEWAY_TOKEN;
    if(url.protocol!=="https:"||!token)throw new Error("Identity gateway configuration missing");
    const response=await fetch(url,{method:"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
    if(!response.ok)throw new Error("Identity gateway unavailable");
    return response.json();
  }
  async lookupCard(pin:string,phone?:string){
    if(!phone||!GHANA_CARD_RE.test(pin)||normalisePhone(phone)!==phone)return null;
    const data=await this.post("/verify",{pin,phone});
    if(data.verified!==true||data.liveness!==true||data.simMatch!==true||!REGIONS.includes(data.region))return null;
    return {region:data.region as Region,fullName:typeof data.fullName==="string"?data.fullName:null};
  }
  async sendOtp(phone:string,code:string){
    if((await this.post("/otp",{phone,code})).accepted!==true)throw new Error("SMS delivery unavailable");
  }
}
