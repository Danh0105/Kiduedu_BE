// src/crypto/crypto-key.service.ts
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class CryptoKeyService {
  private readKey(variable: string): string {
    const keyPath = process.env[variable];
    if (!keyPath)
      throw new ServiceUnavailableException(`VietinBank is not configured: ${variable}`);
    try {
      return fs.readFileSync(path.resolve(keyPath), 'utf8');
    } catch {
      throw new ServiceUnavailableException(`Cannot load VietinBank key: ${variable}`);
    }
  }
  private get privateKey() {
    return this.readKey('VIETINBANK_PRIVATE_KEY_PATH');
  }
  private get publicKey() {
    return this.readKey('VIETINBANK_PUBLIC_KEY_PATH');
  }
  private get notifyCert() {
    return this.readKey('VIETINBANK_NOTIFY_CERT_PATH');
  }

  verify(data: string, signature: string): boolean {
    try {
      const verifier = crypto.createVerify('RSA-SHA256');

      verifier.update(Buffer.from(data, 'utf8'));
      verifier.end();

      const cleanSignature = signature.replace(/[\r\n]/g, '');

      return verifier.verify(
        {
          key: this.notifyCert,
          padding: crypto.constants.RSA_PKCS1_PADDING,
        },
        Buffer.from(cleanSignature, 'base64'),
      );
    } catch (e) {
      console.error('VERIFY ERROR:', e);
      return false;
    }
  }

  /** 👈 DÙNG RIÊNG CHO VIETINBANK NOTIFY */
  verifyNotify(data: string, signature: string): boolean {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(data);
    verifier.end();

    return verifier.verify(this.notifyCert, Buffer.from(signature, 'base64'));
  }

  /** Ký response trả VietinBank */
  sign(data: string): string {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(data, 'utf8');
    signer.end();

    return signer.sign(this.privateKey, 'base64');
  }
}
