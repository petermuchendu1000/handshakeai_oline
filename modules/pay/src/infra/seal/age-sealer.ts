/**
 * age (X25519) sealer (ADR-0017; 35 R-078): seals the W-8BEN PDF to the files age recipient before it leaves the
 * process, so the plaintext is never stored. The recipient public key comes from `FILES_AGE_RECIPIENT_V<n>`; only the
 * decryption identity (held by 26's StreamDecryptedFile) can open it.
 */
import { Encrypter } from 'age-encryption';
import type { SensitiveObjectSealer } from '../../domain/ports';

export class AgeSealer implements SensitiveObjectSealer {
  constructor(readonly recipientRef: string, private readonly recipientPublicKey: string) {}

  async seal(plaintext: Uint8Array): Promise<Uint8Array> {
    const e = new Encrypter();
    e.addRecipient(this.recipientPublicKey);
    return e.encrypt(plaintext);
  }
}
