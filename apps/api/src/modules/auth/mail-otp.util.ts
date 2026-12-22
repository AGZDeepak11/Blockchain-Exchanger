import { randomInt } from 'node:crypto';
import * as net from 'node:net';
import * as tls from 'node:tls';

export function generateSixDigitOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function maskEmailAddress(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  if (!domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export interface SmtpConfig {
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpFrom?: string;
  smtpSecure?: boolean;
  gmailUser?: string;
  gmailAppPassword?: string;
}

export interface DispatchOtpMailInput extends SmtpConfig {
  to: string;
  subject: string;
  code: string;
  purpose: 'login' | 'verify_email' | 'reset_password';
}

export function resolveEffectiveSmtpConfig(cfg: SmtpConfig): {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
} {
  if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
    const port = cfg.smtpPort && cfg.smtpPort > 0 ? cfg.smtpPort : cfg.smtpSecure ? 465 : 587;
    return {
      configured: true,
      host: cfg.smtpHost.trim(),
      port,
      secure: cfg.smtpSecure ?? port === 465,
      user: cfg.smtpUser.trim(),
      pass: cfg.smtpPass,
      from: cfg.smtpFrom?.trim() || cfg.smtpUser.trim(),
    };
  }

  if (cfg.gmailUser && cfg.gmailAppPassword) {
    const gmailUser = cfg.gmailUser.trim();
    return {
      configured: true,
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      user: gmailUser,
      pass: cfg.gmailAppPassword.replace(/\s+/g, ''),
      from: cfg.smtpFrom?.trim() || gmailUser,
    };
  }

  return {
    configured: false,
    host: '',
    port: 465,
    secure: true,
    user: '',
    pass: '',
    from: '',
  };
}

function readSmtpReply(socket: net.Socket | tls.TLSSocket): Promise<{ code: number; message: string }> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('SMTP connection closed unexpectedly'));
    };
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        const match = /^(\d{3})([ -])/.exec(line);
        if (match && match[2] === ' ') {
          cleanup();
          resolve({ code: Number(match[1]), message: buffer.trim() });
          return;
        }
      }
    };
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

async function smtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  expectedCodes: number[],
): Promise<void> {
  const replyPromise = readSmtpReply(socket);
  socket.write(`${command}\r\n`);
  const reply = await replyPromise;
  if (!expectedCodes.includes(reply.code)) {
    throw new Error(`SMTP error (${reply.code}): ${reply.message}`);
  }
}

async function sendViaSmtp(
  input: DispatchOtpMailInput,
  resolved: ReturnType<typeof resolveEffectiveSmtpConfig>,
): Promise<void> {
  let socket: net.Socket | tls.TLSSocket = resolved.secure
    ? tls.connect({ host: resolved.host, port: resolved.port, rejectUnauthorized: true })
    : net.connect({ host: resolved.host, port: resolved.port });

  socket.setTimeout(8000, () => {
    socket.destroy(new Error('SMTP connection timed out'));
  });

  try {
    const greeting = await readSmtpReply(socket);
    if (greeting.code !== 220) {
      throw new Error(`Unexpected SMTP greeting (${greeting.code}): ${greeting.message}`);
    }

    await smtpCommand(socket, 'EHLO localhost', [250]);

    if (!resolved.secure) {
      await smtpCommand(socket, 'STARTTLS', [220]);
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const upgraded = tls.connect(
          { socket, servername: resolved.host, rejectUnauthorized: true },
          () => resolve(upgraded),
        );
        upgraded.once('error', reject);
      });
      await smtpCommand(socket, 'EHLO localhost', [250]);
    }

    await smtpCommand(socket, 'AUTH LOGIN', [334]);
    await smtpCommand(socket, Buffer.from(resolved.user, 'utf8').toString('base64'), [334]);
    await smtpCommand(socket, Buffer.from(resolved.pass, 'utf8').toString('base64'), [235]);
    await smtpCommand(socket, `MAIL FROM:<${resolved.from}>`, [250]);
    await smtpCommand(socket, `RCPT TO:<${input.to}>`, [250, 251]);
    await smtpCommand(socket, 'DATA', [354]);

    const purposeLabel =
      input.purpose === 'login'
        ? 'sign-in'
        : input.purpose === 'reset_password'
          ? 'password reset'
          : 'email verification';
    const ttlMinutes = input.purpose === 'reset_password' ? 10 : 5;

    const mimeMessage = [
      `From: Exchanger Security <${resolved.from}>`,
      `To: <${input.to}>`,
      `Subject: ${input.subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      '',
      `Your Exchanger ${purposeLabel} code is: ${input.code}`,
      '',
      `This code expires in ${ttlMinutes} minutes. Do not share it with anyone.`,
      '.',
    ].join('\r\n');

    await smtpCommand(socket, mimeMessage, [250]);
    await smtpCommand(socket, 'QUIT', [221, 250]).catch(() => undefined);
  } finally {
    socket.destroy();
  }
}

export async function dispatchOtpMail(input: DispatchOtpMailInput): Promise<{
  deliveredVia: 'smtp' | 'dev_preview';
  smtpError?: string;
  preview: {
    to: string;
    subject: string;
    code: string;
    body: string;
  };
}> {
  const purposeLabel =
    input.purpose === 'login'
      ? 'sign-in'
      : input.purpose === 'reset_password'
        ? 'password reset'
        : 'email verification';
  const ttlMinutes = input.purpose === 'reset_password' ? 10 : 5;

  const resolved = resolveEffectiveSmtpConfig(input);
  if (resolved.configured) {
    try {
      await sendViaSmtp(input, resolved);
      return {
        deliveredVia: 'smtp',
        preview: {
          to: input.to,
          subject: input.subject,
          code: '',
          body: `Verification code delivered via ${resolved.host}. Check your Gmail inbox.`,
        },
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (process.env.NODE_ENV === 'production') {
        throw err;
      }
      return {
        deliveredVia: 'dev_preview',
        smtpError: reason,
        preview: {
          to: input.to,
          subject: input.subject,
          code: input.code,
          body: `SMTP failed (${reason}). Use dev code ${input.code} (expires in ${ttlMinutes} min).`,
        },
      };
    }
  }

  return {
    deliveredVia: 'dev_preview',
    preview: {
      to: input.to,
      subject: input.subject,
      code: input.code,
      body: `Your Exchanger ${purposeLabel} code is ${input.code} (expires in ${ttlMinutes} minutes).`,
    },
  };
}
