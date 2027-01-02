import type { Consent, PushClient } from "./enrollment";
export type NativeInvoke = (command: string, args?: object) => Promise<unknown>;
/** Explicitly constructed in Android UI, never runs during startup on other platforms. */
export async function createAndroidPushClient(invoke: NativeInvoke): Promise<PushClient> {
  const call = async (action: string, extra: object = {}) => {
    const answer = await invoke("android_announcement", { args: { action, ...extra } });
    if (!answer || typeof answer !== "object" || !("value" in answer))
      throw Error("Notification unavailable");
    return answer.value;
  };
  const configured = (await call("configured").catch(() => false)) === true;
  const permission = async (action: string): Promise<NotificationPermission | "unsupported"> => {
    if (!configured) return "unsupported";
    const x = await call(action);
    return x === "default" || x === "denied" || x === "granted" ? x : "unsupported";
  };
  return {
    platform: "android",
    configured: () => configured,
    permission: () => permission("permission"),
    requestPermission: () => permission("requestPermission"),
    async getToken() {
      if (!configured || (await permission("permission")) !== "granted") return null;
      const token = await call("getToken");
      return typeof token === "string" ? token : null;
    },
    async deleteToken() {
      if (configured && (await call("deleteToken")) !== true)
        throw Error("Notification unavailable");
    },
    async setLocalConsent(consent: Consent | null) {
      if (!configured) {
        if (consent) throw Error("Notification unavailable");
        return;
      }
      if (
        (await call("setConsent", consent ? { enabled: true, ...consent } : { enabled: false })) !==
        true
      )
        throw Error("Notification unavailable");
    },
  };
}
export async function consumeAndroidInboxTap(
  invoke: NativeInvoke,
): Promise<"/notifications" | null> {
  try {
    const x = await invoke("android_announcement", { args: { action: "consumeTap" } });
    return x && typeof x === "object" && "value" in x && x.value === true ? "/notifications" : null;
  } catch {
    return null;
  }
}
