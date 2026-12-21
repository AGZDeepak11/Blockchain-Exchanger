import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';

export function toBase64Url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function fromBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${pad}`, 'base64');
}

interface CborCursor {
  buf: Buffer;
  offset: number;
}

function readUint(cursor: CborCursor, additional: number): number {
  if (additional < 24) return additional;
  if (additional === 24) {
    const val = cursor.buf.readUInt8(cursor.offset);
    cursor.offset += 1;
    return val;
  }
  if (additional === 25) {
    const val = cursor.buf.readUInt16BE(cursor.offset);
    cursor.offset += 2;
    return val;
  }
  if (additional === 26) {
    const val = cursor.buf.readUInt32BE(cursor.offset);
    cursor.offset += 4;
    return val;
  }
  throw new BadRequestException({
    code: 'INVALID_WEBAUTHN_CBOR',
    message: 'Unsupported CBOR integer width',
  });
}

function decodeCborItem(cursor: CborCursor): unknown {
  if (cursor.offset >= cursor.buf.length) {
    throw new BadRequestException({
      code: 'INVALID_WEBAUTHN_CBOR',
      message: 'Unexpected end of CBOR payload',
    });
  }

  const initial = cursor.buf.readUInt8(cursor.offset);
  cursor.offset += 1;
  const major = initial >> 5;
  const additional = initial & 0x1f;

  switch (major) {
    case 0: // Unsigned integer
      return readUint(cursor, additional);
    case 1: // Negative integer (-1 - n)
      return -1 - readUint(cursor, additional);
    case 2: {
      // Byte string
      const len = readUint(cursor, additional);
      const slice = cursor.buf.subarray(cursor.offset, cursor.offset + len);
      cursor.offset += len;
      return slice;
    }
    case 3: {
      // UTF-8 string
      const len = readUint(cursor, additional);
      const slice = cursor.buf.subarray(cursor.offset, cursor.offset + len).toString('utf8');
      cursor.offset += len;
      return slice;
    }
    case 4: {
      // Array
      const len = readUint(cursor, additional);
      const arr: unknown[] = [];
      for (let i = 0; i < len; i++) {
        arr.push(decodeCborItem(cursor));
      }
      return arr;
    }
    case 5: {
      // Map (preserve numeric/string keys)
      const len = readUint(cursor, additional);
      const map = new Map<string | number, unknown>();
      for (let i = 0; i < len; i++) {
        const key = decodeCborItem(cursor);
        const val = decodeCborItem(cursor);
        if (typeof key === 'string' || typeof key === 'number') {
          map.set(key, val);
        }
      }
      return map;
    }
    case 6: // Semantic tag (skip tag and decode tagged item)
      readUint(cursor, additional);
      return decodeCborItem(cursor);
    case 7:
      if (additional === 20) return false;
      if (additional === 21) return true;
      if (additional === 22) return null;
      return undefined;
    default:
      throw new BadRequestException({
        code: 'INVALID_WEBAUTHN_CBOR',
        message: 'Unsupported CBOR major type',
      });
  }
}

export function decodeCbor(buf: Buffer): unknown {
  return decodeCborItem({ buf, offset: 0 });
}

function coseMapToSpkiPem(coseKey: Map<string | number, unknown>): {
  algorithm: number;
  publicKeyPem: string;
} {
  const kty = coseKey.get(1);
  const alg = Number(coseKey.get(3));

  if (kty === 2 && alg === -7) {
    // EC2 P-256 (ES256)
    const crv = coseKey.get(-1);
    const x = coseKey.get(-2);
    const y = coseKey.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_PASSKEY_KEY',
        message: 'Invalid EC2 P-256 COSE public key',
      });
    }
    const keyObj = createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: toBase64Url(x),
        y: toBase64Url(y),
      },
      format: 'jwk',
    });
    return {
      algorithm: alg,
      publicKeyPem: keyObj.export({ format: 'pem', type: 'spki' }).toString(),
    };
  }

  if (kty === 3 && alg === -257) {
    // RSA RS256
    const n = coseKey.get(-1);
    const e = coseKey.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_PASSKEY_KEY',
        message: 'Invalid RSA COSE public key',
      });
    }
    const keyObj = createPublicKey({
      key: {
        kty: 'RSA',
        n: toBase64Url(n),
        e: toBase64Url(e),
      },
      format: 'jwk',
    });
    return {
      algorithm: alg,
      publicKeyPem: keyObj.export({ format: 'pem', type: 'spki' }).toString(),
    };
  }

  if (kty === 1 && alg === -8) {
    // OKP Ed25519 (EdDSA)
    const crv = coseKey.get(-1);
    const x = coseKey.get(-2);
    if (crv !== 6 || !Buffer.isBuffer(x)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_PASSKEY_KEY',
        message: 'Invalid Ed25519 COSE public key',
      });
    }
    const keyObj = createPublicKey({
      key: {
        kty: 'OKP',
        crv: 'Ed25519',
        x: toBase64Url(x),
      },
      format: 'jwk',
    });
    return {
      algorithm: alg,
      publicKeyPem: keyObj.export({ format: 'pem', type: 'spki' }).toString(),
    };
  }

  throw new BadRequestException({
    code: 'UNSUPPORTED_PASSKEY_ALGORITHM',
    message: `Unsupported passkey algorithm (${String(alg)}). Use ES256, RS256, or Ed25519.`,
  });
}

function validateClientData(
  clientDataJSONB64Url: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  allowedOrigins: string[],
): { clientDataBuffer: Buffer; origin: string } {
  const clientDataBuffer = fromBase64Url(clientDataJSONB64Url);
  let parsed: { type?: string; challenge?: string; origin?: string };
  try {
    parsed = JSON.parse(clientDataBuffer.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
  } catch {
    throw new BadRequestException({
      code: 'INVALID_PASSKEY_CLIENT_DATA',
      message: 'Malformed WebAuthn clientDataJSON',
    });
  }

  if (parsed.type !== expectedType) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_TYPE',
      message: 'WebAuthn client data type mismatch',
    });
  }

  if (parsed.challenge !== expectedChallenge) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_CHALLENGE',
      message: 'WebAuthn challenge expired or mismatched',
    });
  }

  if (!parsed.origin || !allowedOrigins.includes(parsed.origin)) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_ORIGIN',
      message: `Origin ${parsed.origin ?? 'unknown'} is not permitted for WebAuthn`,
    });
  }

  return { clientDataBuffer, origin: parsed.origin };
}

export function verifyPasskeyRegistration(input: {
  attestationObject: string;
  clientDataJSON: string;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: string[];
}): {
  credentialId: string;
  publicKeyPem: string;
  algorithm: number;
  signCount: number;
} {
  validateClientData(
    input.clientDataJSON,
    'webauthn.create',
    input.expectedChallenge,
    input.allowedOrigins,
  );

  const attestationBuf = fromBase64Url(input.attestationObject);
  const decoded = decodeCbor(attestationBuf);
  if (!(decoded instanceof Map)) {
    throw new BadRequestException({
      code: 'INVALID_PASSKEY_ATTESTATION',
      message: 'Invalid WebAuthn attestation object',
    });
  }

  const authData = decoded.get('authData');
  if (!Buffer.isBuffer(authData) || authData.length < 55) {
    throw new BadRequestException({
      code: 'INVALID_PASSKEY_AUTH_DATA',
      message: 'Missing or truncated authenticatorData',
    });
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedRpHash = createHash('sha256').update(input.expectedRpId).digest();
  if (!rpIdHash.equals(expectedRpHash)) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_RP_ID',
      message: 'Passkey relying party ID mismatch',
    });
  }

  const flags = authData.readUInt8(32);
  const userPresent = (flags & 0x01) !== 0;
  const attestedCredentialIncluded = (flags & 0x40) !== 0;
  if (!userPresent || !attestedCredentialIncluded) {
    throw new BadRequestException({
      code: 'INVALID_PASSKEY_FLAGS',
      message: 'Authenticator did not provide attested credential or user presence',
    });
  }

  const signCount = authData.readUInt32BE(33);
  const credIdLength = authData.readUInt16BE(53);
  const credIdStart = 55;
  const credIdEnd = credIdStart + credIdLength;
  if (authData.length <= credIdEnd) {
    throw new BadRequestException({
      code: 'INVALID_PASSKEY_CREDENTIAL_ID',
      message: 'Truncated credential ID in authenticatorData',
    });
  }

  const credentialId = toBase64Url(authData.subarray(credIdStart, credIdEnd));
  const coseKeyRaw = decodeCbor(authData.subarray(credIdEnd));
  if (!(coseKeyRaw instanceof Map)) {
    throw new BadRequestException({
      code: 'INVALID_PASSKEY_COSE_KEY',
      message: 'Malformed COSE credential public key',
    });
  }

  const { algorithm, publicKeyPem } = coseMapToSpkiPem(coseKeyRaw);
  return { credentialId, publicKeyPem, algorithm, signCount };
}

export function verifyPasskeyAssertion(input: {
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: string[];
  publicKeyPem: string;
  algorithm: number;
  previousSignCount: number;
}): { nextSignCount: number } {
  const { clientDataBuffer } = validateClientData(
    input.clientDataJSON,
    'webauthn.get',
    input.expectedChallenge,
    input.allowedOrigins,
  );

  const authData = fromBase64Url(input.authenticatorData);
  if (authData.length < 37) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_AUTH_DATA',
      message: 'Malformed authenticator assertion data',
    });
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedRpHash = createHash('sha256').update(input.expectedRpId).digest();
  if (!rpIdHash.equals(expectedRpHash)) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_RP_ID',
      message: 'Passkey relying party ID mismatch',
    });
  }

  const flags = authData.readUInt8(32);
  if ((flags & 0x01) === 0) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_FLAGS',
      message: 'User presence check failed on passkey',
    });
  }

  const signCount = authData.readUInt32BE(33);
  if (input.previousSignCount > 0 && signCount > 0 && signCount <= input.previousSignCount) {
    throw new UnauthorizedException({
      code: 'PASSKEY_CLONE_SUSPECTED',
      message: 'Passkey sign counter regression detected',
    });
  }

  const clientDataHash = createHash('sha256').update(clientDataBuffer).digest();
  const signedPayload = Buffer.concat([authData, clientDataHash]);
  const signatureBuf = fromBase64Url(input.signature);
  const keyObj = createPublicKey(input.publicKeyPem);

  let valid = false;
  if (input.algorithm === -8) {
    valid = cryptoVerify(null, signedPayload, keyObj, signatureBuf);
  } else if (input.algorithm === -7) {
    valid = cryptoVerify('sha256', signedPayload, keyObj, signatureBuf);
    if (!valid && signatureBuf.length === 64) {
      valid = cryptoVerify(
        'sha256',
        signedPayload,
        { key: keyObj, dsaEncoding: 'ieee-p1363' },
        signatureBuf,
      );
    }
  } else if (input.algorithm === -257) {
    valid = cryptoVerify('sha256', signedPayload, keyObj, signatureBuf);
  }

  if (!valid) {
    throw new UnauthorizedException({
      code: 'INVALID_PASSKEY_SIGNATURE',
      message: 'Passkey cryptographic signature verification failed',
    });
  }

  return { nextSignCount: signCount > 0 ? signCount : input.previousSignCount };
}
