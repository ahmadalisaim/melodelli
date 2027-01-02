/** Platform enrollment contract. Only an explicit user action can trigger an OS prompt or FCM token request. */
export type PushPlatform = "web" | "android";
export type Consent = { updates: boolean; news: boolean; service: boolean };
export type Lease = Readonly<{ subject: string; device: string; isCurrent: () => boolean }>;
export type EnrollmentResult =
  | "enabled"
  | "disabled"
  | "permission-pending"
  | "denied"
  | "unsupported"
  | "unavailable"
  | "stale"
  | "retry-revoke";
export interface PushClient {
  platform: PushPlatform;
  configured(): boolean;
  permission(): Promise<NotificationPermission | "unsupported">;
  requestPermission(): Promise<NotificationPermission | "unsupported">;
  getToken(): Promise<string | null>;
  deleteToken(): Promise<void>;
  // Local device handler consent. Must not contain account tokens or provider endpoint.
  setLocalConsent(consent: Consent | null): Promise<void>;
}
export interface RegistrationClient {
  // implementation gets the bearer session from verified active lease; token is only passed to trusted endpoint.
  register(lease: Lease, platform: PushPlatform, token: string, consent: Consent): Promise<boolean>;
  revoke(lease: Lease, platform: PushPlatform): Promise<boolean>;
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function validLease(lease: Lease | null): lease is Lease {
  return !!lease && uuid.test(lease.subject) && uuid.test(lease.device) && lease.isCurrent();
}
function validConsent(c: Consent) {
  return (
    typeof c.updates === "boolean" && typeof c.news === "boolean" && typeof c.service === "boolean"
  );
}
export class Enrollment {
  private busy = false;
  private generation = 0;
  constructor(
    private client: PushClient,
    private registration: RegistrationClient,
  ) {}
  async enable(
    lease: Lease | null,
    consent: Consent,
    explicit: boolean,
  ): Promise<EnrollmentResult> {
    if (
      !explicit ||
      !validLease(lease) ||
      !validConsent(consent) ||
      !this.client.configured() ||
      this.busy
    )
      return "unavailable";
    this.busy = true;
    const generation = this.generation;
    const current = () => generation === this.generation && validLease(lease);
    try {
      let permission = await this.client.permission();
      if (!current()) return "stale";
      if (permission === "default") permission = await this.client.requestPermission();
      if (!current()) return "stale";
      if (permission !== "granted")
        return permission === "default"
          ? "permission-pending"
          : permission === "denied"
            ? "denied"
            : "unsupported";
      const token = await this.client.getToken();
      if (!token?.trim() || token.length > 4096) return "unavailable";
      if (!current()) {
        await this.client.deleteToken().catch(() => {});
        return "stale";
      }
      if (!(await this.registration.register(lease, this.client.platform, token, consent))) {
        // A failed acknowledgement may mean the server stored the registration.
        await this.client.setLocalConsent(null).catch(() => {});
        await this.registration.revoke(lease, this.client.platform).catch(() => false);
        await this.client.deleteToken().catch(() => {});
        return "unavailable";
      }
      if (!current()) {
        // Best-effort revoke bound to ORIGINAL lease only; never use the new account.
        await this.registration.revoke(lease, this.client.platform).catch(() => false);
        await this.client.deleteToken().catch(() => {});
        return "stale";
      }
      await this.client.setLocalConsent(consent);
      if (!current()) {
        await this.client.setLocalConsent(null);
        await this.registration.revoke(lease, this.client.platform).catch(() => false);
        await this.client.deleteToken().catch(() => {});
        return "stale";
      }
      return "enabled";
    } catch {
      await this.client.setLocalConsent(null).catch(() => {});
      await this.registration.revoke(lease, this.client.platform).catch(() => false);
      await this.client.deleteToken().catch(() => {});
      return "unavailable";
    } finally {
      this.busy = false;
    }
  }
  // Called only for an already opted-in lease when app foregrounds or the SDK signals rotation.
  // Never prompts or automatically enrolls guest/logged-out users.
  async refresh(lease: Lease | null, consent: Consent | null): Promise<EnrollmentResult> {
    if (
      !validLease(lease) ||
      !consent ||
      !validConsent(consent) ||
      !this.client.configured() ||
      this.busy
    )
      return "unavailable";
    this.busy = true;
    const generation = this.generation;
    const current = () => generation === this.generation && validLease(lease);
    try {
      const permission = await this.client.permission();
      if (!current()) return "stale";
      if (permission !== "granted") {
        await this.client.setLocalConsent(null).catch(() => {});
        await this.registration.revoke(lease, this.client.platform).catch(() => false);
        return "unavailable";
      }
      const token = await this.client.getToken();
      if (!token?.trim() || token.length > 4096 || !current()) return "stale";
      const registered = await this.registration.register(
        lease,
        this.client.platform,
        token,
        consent,
      );
      if (!current()) {
        if (registered)
          await this.registration.revoke(lease, this.client.platform).catch(() => false);
        return "stale";
      }
      return registered ? "enabled" : "unavailable";
    } catch {
      return "unavailable";
    } finally {
      this.busy = false;
    }
  }
  async disable(lease: Lease | null): Promise<EnrollmentResult> {
    this.generation++;
    // Immediately stop local display, even if server unavailable.
    try {
      await this.client.setLocalConsent(null);
    } catch {
      return "retry-revoke";
    }
    if (this.busy) return "retry-revoke";
    this.busy = true;
    try {
      if (!validLease(lease)) return "retry-revoke";
      const revoked = await this.registration.revoke(lease, this.client.platform);
      if (!revoked) return "retry-revoke";
      await this.client.deleteToken();
      return "disabled";
    } catch {
      return "retry-revoke";
    } finally {
      this.busy = false;
    }
  }
}
