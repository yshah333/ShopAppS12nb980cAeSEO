/**
 * Wraps a SessionStorage so Shopify access/refresh tokens are encrypted at rest
 * (AES-256-GCM). Tokens are only ever decrypted server-side.
 */
import type { SessionStorage } from "@shopify/shopify-app-session-storage";
import { Session } from "@shopify/shopify-app-react-router/server";
import { decryptString, encryptString } from "./crypto.server";

export class EncryptedSessionStorage implements SessionStorage {
  constructor(
    private readonly inner: SessionStorage,
    private readonly key: Buffer | null,
  ) {}

  private transform(session: Session, fn: (v: string) => string): Session {
    if (!this.key) return session;
    const obj = session.toObject();
    return new Session({
      ...obj,
      accessToken: obj.accessToken ? fn(obj.accessToken) : obj.accessToken,
      refreshToken: obj.refreshToken ? fn(obj.refreshToken) : obj.refreshToken,
    });
  }

  storeSession(session: Session) {
    const key = this.key;
    return this.inner.storeSession(
      key ? this.transform(session, (v) => encryptString(v, key)) : session,
    );
  }

  async loadSession(id: string) {
    const s = await this.inner.loadSession(id);
    const key = this.key;
    return s && key ? this.transform(s, (v) => decryptString(v, key)) : s;
  }

  deleteSession(id: string) {
    return this.inner.deleteSession(id);
  }

  deleteSessions(ids: string[]) {
    return this.inner.deleteSessions(ids);
  }

  async findSessionsByShop(shop: string) {
    const list = await this.inner.findSessionsByShop(shop);
    const key = this.key;
    return key ? list.map((s) => this.transform(s, (v) => decryptString(v, key))) : list;
  }
}
