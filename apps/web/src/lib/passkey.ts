export function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binary = atob(`${base64}${pad}`);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

export function isIpHostnameForWebAuthn(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(window.location.hostname);
}

export function getLocalhostOriginUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173';
  const port = window.location.port ? `:${window.location.port}` : '';
  return `${window.location.protocol}//localhost${port}${window.location.pathname}${window.location.search}`;
}

export interface ServerPasskeyRegistrationOptions {
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
  timeout: number;
  attestation: AttestationConveyancePreference;
  excludeCredentials: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  authenticatorSelection: AuthenticatorSelectionCriteria;
}

export interface ServerPasskeyLoginOptions {
  challengeToken: string;
  publicKey: {
    challenge: string;
    timeout: number;
    rpId: string;
    userVerification: UserVerificationRequirement;
    allowCredentials: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  };
}

export async function createBrowserPasskey(options: ServerPasskeyRegistrationOptions): Promise<{
  credentialId: string;
  rawId: string;
  attestationObject: string;
  clientDataJSON: string;
  transports: string[];
}> {
  if (!isWebAuthnSupported()) {
    throw new Error('This browser does not support WebAuthn / Passkeys.');
  }
  if (isIpHostnameForWebAuthn()) {
    throw new Error(
      'WebAuthn Passkeys require a domain origin (localhost instead of 127.0.0.1).',
    );
  }

  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: options.rp,
      user: {
        id: base64UrlToUint8Array(options.user.id),
        name: options.user.name,
        displayName: options.user.displayName,
      },
      challenge: base64UrlToUint8Array(options.challenge),
      pubKeyCredParams: options.pubKeyCredParams,
      timeout: options.timeout,
      attestation: options.attestation,
      excludeCredentials: options.excludeCredentials.map((cred) => ({
        id: base64UrlToUint8Array(cred.id),
        type: cred.type,
        transports: cred.transports,
      })),
      authenticatorSelection: options.authenticatorSelection,
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Passkey registration was cancelled.');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const transports =
    typeof response.getTransports === 'function' ? response.getTransports() : [];

  return {
    credentialId: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    attestationObject: bufferToBase64Url(response.attestationObject),
    clientDataJSON: bufferToBase64Url(response.clientDataJSON),
    transports,
  };
}

export async function getBrowserPasskeyAssertion(options: ServerPasskeyLoginOptions['publicKey']): Promise<{
  credentialId: string;
  rawId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
  userHandle: string | null;
}> {
  if (!isWebAuthnSupported()) {
    throw new Error('This browser does not support WebAuthn / Passkeys.');
  }
  if (isIpHostnameForWebAuthn()) {
    throw new Error(
      'WebAuthn Passkeys require a domain origin (localhost instead of 127.0.0.1).',
    );
  }

  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(options.challenge),
      timeout: options.timeout,
      rpId: options.rpId,
      userVerification: options.userVerification,
      allowCredentials: options.allowCredentials.map((cred) => ({
        id: base64UrlToUint8Array(cred.id),
        type: cred.type,
        transports: cred.transports,
      })),
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Passkey verification was cancelled.');
  }

  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    credentialId: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    authenticatorData: bufferToBase64Url(response.authenticatorData),
    clientDataJSON: bufferToBase64Url(response.clientDataJSON),
    signature: bufferToBase64Url(response.signature),
    userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : null,
  };
}
