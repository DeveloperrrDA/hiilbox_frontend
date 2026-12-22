import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
}

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  fromEmail?: string;
  fromName?: string;
  replyToEmail?: string;
  replyToName?: string;
}

interface SmtpResponse {
  code: number;
  message: string;
  lines: string[];
}

interface SmtpConnection {
  readResponse: () => Promise<SmtpResponse>;
  writeLine: (command: string) => Promise<void>;
  writeRaw: (payload: string) => Promise<void>;
  upgradeToTls: () => Promise<void>;
  close: () => Promise<void>;
}

interface WorkerdReadResult {
  value?: Uint8Array | ArrayBuffer;
  done: boolean;
}

interface WorkerdReader {
  read: () => Promise<WorkerdReadResult>;
  releaseLock: () => void;
}

interface WorkerdWriter {
  write: (chunk: Uint8Array) => Promise<unknown>;
  releaseLock: () => void;
}

interface WorkerdSocket {
  readable: { getReader: () => WorkerdReader };
  writable: { getWriter: () => WorkerdWriter };
  startTls: () => WorkerdSocket;
  close: () => Promise<unknown>;
}

interface WorkerdConnectOptions {
  secureTransport: "off" | "on" | "starttls";
  allowHalfOpen: boolean;
}

type WorkerdConnectFn = (
  address: { hostname: string; port: number },
  options: WorkerdConnectOptions
) => WorkerdSocket;

const SMTP_TIMEOUT_MS = 15_000;

export async function getRuntimeEnv(key: string): Promise<string> {
  const fromProcess = (process.env[key] || "").trim();
  if (fromProcess) return fromProcess;

  try {
    const { env } = await getCloudflareContext({ async: true });
    const typed = env as Record<string, unknown> | undefined;
    return String(typed?.[key] ?? "").trim();
  } catch {
    return "";
  }
}

export async function loadSmtpConfig(): Promise<SmtpConfig> {
  const [host, rawPort, rawSecure, user, pass, rawFrom, rawFromName] =
    await Promise.all([
      getRuntimeEnv("SMTP_HOST"),
      getRuntimeEnv("SMTP_PORT"),
      getRuntimeEnv("SMTP_SECURE"),
      getRuntimeEnv("SMTP_USER"),
      getRuntimeEnv("SMTP_PASS"),
      getRuntimeEnv("SMTP_FROM"),
      getRuntimeEnv("SMTP_FROM_NAME"),
    ]);

  if (!host || !user || !pass) {
    throw new Error(
      "SMTP credentials are not configured (SMTP_HOST, SMTP_USER, SMTP_PASS)."
    );
  }

  const port = Number(rawPort || "465");
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid SMTP_PORT: ${rawPort}`);
  }
  if (port === 25) {
    throw new Error(
      "Port 25 is blocked on Cloudflare Workers. Use port 465 (SSL/TLS) or 587 (STARTTLS)."
    );
  }

  const secure = rawSecure
    ? ["true", "1", "yes", "on"].includes(rawSecure.toLowerCase())
    : port === 465;

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromEmail: rawFrom || "no-reply@hiilbox.com",
    fromName: rawFromName || "Hiilbox",
  };
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} (after ${ms}ms)`)),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function cleanHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeMimeWord(value: string): string {
  const clean = cleanHeaderValue(value);
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, "utf-8").toString("base64")}?=`;
}

function formatAddress(email: string, name?: string): string {
  const cleanEmail = cleanHeaderValue(email).replace(/[<>]/g, "");
  if (!name || !name.trim()) return `<${cleanEmail}>`;
  const cleanName = cleanHeaderValue(name);
  if (/^[A-Za-z0-9 ._-]+$/.test(cleanName)) {
    return `"${cleanName}" <${cleanEmail}>`;
  }
  return `${encodeMimeWord(cleanName)} <${cleanEmail}>`;
}

function toBase64Wrapped(content: string): string {
  const b64 = Buffer.from(content, "utf-8").toString("base64");
  if (!b64) return "";
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

function dotStuff(rawMessage: string): string {
  return rawMessage
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

function parseRecipients(to: string | string[]): string[] {
  const rawList = Array.isArray(to) ? to : to.split(/[,;]+/);
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const item of rawList) {
    const email = cleanHeaderValue(item).replace(/^<|>$/g, "");
    if (!email) continue;
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
      throw new Error(`Invalid recipient email address: ${email}`);
    }
    const lower = email.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      valid.push(email);
    }
  }

  if (valid.length === 0) {
    throw new Error("At least one recipient email address is required.");
  }
  return valid;
}

function buildMimeMessage(params: {
  fromEmail: string;
  fromName: string;
  toList: string[];
  replyToEmail?: string;
  replyToName?: string;
  subject: string;
  text: string;
  html?: string;
  domain: string;
}): string {
  const boundary = `hiilbox_${crypto.randomUUID().replace(/-/g, "")}`;
  const dateHeader = new Date().toUTCString().replace(/GMT$/, "+0000");
  const messageId = `<${crypto.randomUUID()}@${params.domain}>`;

  const headers: string[] = [
    `From: ${formatAddress(params.fromEmail, params.fromName)}`,
    `To: ${params.toList.join(", ")}`,
  ];

  if (params.replyToEmail) {
    headers.push(
      `Reply-To: ${formatAddress(params.replyToEmail, params.replyToName)}`
    );
  }

  headers.push(
    `Subject: ${encodeMimeWord(params.subject)}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    "X-Mailer: Hiilbox-Platform"
  );

  if (params.html) {
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    return [
      ...headers,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      toBase64Wrapped(params.text),
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      toBase64Wrapped(params.html),
      `--${boundary}--`,
      "",
    ].join("\r\n");
  }

  headers.push(
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64"
  );
  return [...headers, "", toBase64Wrapped(params.text), ""].join("\r\n");
}

async function getCloudflareConnect(): Promise<WorkerdConnectFn | null> {
  const builtinLoader = (
    process as unknown as {
      getBuiltinModule?: (id: string) => { connect?: unknown } | undefined;
    }
  ).getBuiltinModule;

  if (typeof builtinLoader === "function") {
    const mod = builtinLoader("cloudflare:sockets");
    if (mod && typeof mod.connect === "function") {
      return mod.connect as WorkerdConnectFn;
    }
  }

  try {
    // @ts-ignore - Resolved natively at runtime inside Cloudflare Workers (workerd)
    const mod = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "cloudflare:sockets");
    if (mod && typeof mod.connect === "function") {
      return mod.connect as unknown as WorkerdConnectFn;
    }
  } catch {
    // Not running inside workerd; fall back to Node.js sockets for local `next dev`
  }

  return null;
}

async function createWorkerdConnection(
  connectFn: WorkerdConnectFn,
  host: string,
  port: number,
  implicitTls: boolean
): Promise<SmtpConnection> {
  let socket = connectFn(
    { hostname: host, port },
    {
      secureTransport: implicitTls ? "on" : "starttls",
      allowHalfOpen: false,
    }
  );

  let reader = socket.readable.getReader();
  let writer = socket.writable.getWriter();
  let decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  const readResponse = async (): Promise<SmtpResponse> => {
    const lines: string[] = [];

    while (true) {
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
        buffer = buffer.slice(newlineIdx + 1);

        if (line.length > 0) {
          lines.push(line);
          if (/^\d{3}(?: |$)/.test(line)) {
            return {
              code: Number(line.slice(0, 3)),
              message: lines.join("\n"),
              lines,
            };
          }
        }
        newlineIdx = buffer.indexOf("\n");
      }

      const { value, done } = await withTimeout(
        reader.read(),
        SMTP_TIMEOUT_MS,
        "SMTP read timed out"
      );

      if (done) {
        throw new Error(
          `SMTP connection closed unexpectedly (${lines.join(" | ") || "no greeting"}).`
        );
      }

      if (value) {
        buffer += decoder.decode(value, { stream: true });
      }
    }
  };

  const writeRaw = async (payload: string): Promise<void> => {
    await withTimeout(
      writer.write(encoder.encode(payload)),
      SMTP_TIMEOUT_MS,
      "SMTP write timed out"
    );
  };

  const writeLine = async (command: string): Promise<void> => {
    await writeRaw(`${command}\r\n`);
  };

  const upgradeToTls = async (): Promise<void> => {
    reader.releaseLock();
    writer.releaseLock();
    socket = socket.startTls();
    reader = socket.readable.getReader();
    writer = socket.writable.getWriter();
    decoder = new TextDecoder();
    buffer = "";
  };

  const close = async (): Promise<void> => {
    try {
      reader.releaseLock();
    } catch {}
    try {
      writer.releaseLock();
    } catch {}
    try {
      await socket.close();
    } catch {}
  };

  return { readResponse, writeLine, writeRaw, upgradeToTls, close };
}

async function createNodeConnection(
  host: string,
  port: number,
  implicitTls: boolean
): Promise<SmtpConnection> {
  const net = await import("node:net");
  const tls = await import("node:tls");

  let buffer = "";
  let socketError: Error | null = null;
  let socketClosed = false;
  let wakeWaiter: (() => void) | null = null;

  const notify = () => {
    if (wakeWaiter) {
      const fn = wakeWaiter;
      wakeWaiter = null;
      fn();
    }
  };

  const attachListeners = (s: import("node:net").Socket) => {
    s.on("data", (chunk: Buffer | string) => {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf-8");
      notify();
    });
    s.on("error", (err: Error) => {
      socketError = err;
      notify();
    });
    s.on("close", () => {
      socketClosed = true;
      notify();
    });
  };

  let sock: import("node:net").Socket = await withTimeout(
    new Promise<import("node:net").Socket>((resolve, reject) => {
      const s = implicitTls
        ? tls.connect({ host, port, servername: host }, () => resolve(s))
        : net.createConnection({ host, port }, () => resolve(s));
      s.once("error", reject);
    }),
    SMTP_TIMEOUT_MS,
    "SMTP connect timed out"
  );

  attachListeners(sock);

  const readResponse = async (): Promise<SmtpResponse> => {
    const lines: string[] = [];

    while (true) {
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
        buffer = buffer.slice(newlineIdx + 1);

        if (line.length > 0) {
          lines.push(line);
          if (/^\d{3}(?: |$)/.test(line)) {
            return {
              code: Number(line.slice(0, 3)),
              message: lines.join("\n"),
              lines,
            };
          }
        }
        newlineIdx = buffer.indexOf("\n");
      }

      if (socketError) throw socketError;
      if (socketClosed) {
        throw new Error(
          `SMTP connection closed unexpectedly (${lines.join(" | ") || "EOF"}).`
        );
      }

      await withTimeout(
        new Promise<void>((resolve) => {
          wakeWaiter = resolve;
        }),
        SMTP_TIMEOUT_MS,
        "SMTP read timed out"
      );
    }
  };

  const writeRaw = async (payload: string): Promise<void> => {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        sock.write(payload, "utf-8", (err) => (err ? reject(err) : resolve()));
      }),
      SMTP_TIMEOUT_MS,
      "SMTP write timed out"
    );
  };

  const writeLine = async (command: string): Promise<void> => {
    await writeRaw(`${command}\r\n`);
  };

  const upgradeToTls = async (): Promise<void> => {
    sock.removeAllListeners("data");
    sock.removeAllListeners("error");
    sock.removeAllListeners("close");
    sock.pause();
    buffer = "";

    const upgraded = await withTimeout(
      new Promise<import("node:tls").TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect(
          { socket: sock, servername: host },
          () => resolve(tlsSock)
        );
        tlsSock.once("error", reject);
      }),
      SMTP_TIMEOUT_MS,
      "SMTP STARTTLS handshake timed out"
    );

    sock = upgraded;
    attachListeners(sock);
    sock.resume();
  };

  const close = async (): Promise<void> => {
    try {
      sock.destroy();
    } catch {}
  };

  return { readResponse, writeLine, writeRaw, upgradeToTls, close };
}

async function openSmtpConnection(
  config: SmtpConfig
): Promise<SmtpConnection> {
  const cfConnect = await getCloudflareConnect();
  if (cfConnect) {
    return createWorkerdConnection(
      cfConnect,
      config.host,
      config.port,
      config.secure
    );
  }
  return createNodeConnection(config.host, config.port, config.secure);
}

function assertCode(
  res: SmtpResponse,
  expected: number[],
  step: string
): void {
  if (!expected.includes(res.code)) {
    throw new Error(`SMTP ${step} failed (${res.code}): ${res.message}`);
  }
}

export async function sendPlatformEmail(
  input: SendEmailInput
): Promise<{ accepted: string[] }> {
  const config = await loadSmtpConfig();
  const fromEmail = cleanHeaderValue(input.fromEmail || config.fromEmail);
  const fromName = cleanHeaderValue(input.fromName || config.fromName);
  const toList = parseRecipients(input.to);

  const rawDomain = fromEmail.split("@")[1] || "hiilbox.com";
  const heloDomain = /^[a-zA-Z0-9.-]+$/.test(rawDomain)
    ? rawDomain
    : "hiilbox.com";

  const conn = await openSmtpConnection(config);

  try {
    // 1. Server Greeting
    const greeting = await conn.readResponse();
    assertCode(greeting, [220], "greeting");

    // 2. Initial EHLO
    await conn.writeLine(`EHLO ${heloDomain}`);
    let ehlo = await conn.readResponse();
    assertCode(ehlo, [250], "EHLO");

    // 3. Upgrade to TLS via STARTTLS when using port 587 / secure=false
    if (!config.secure) {
      await conn.writeLine("STARTTLS");
      const startTlsRes = await conn.readResponse();
      assertCode(startTlsRes, [220], "STARTTLS");

      await conn.upgradeToTls();

      await conn.writeLine(`EHLO ${heloDomain}`);
      ehlo = await conn.readResponse();
      assertCode(ehlo, [250], "post-STARTTLS EHLO");
    }

    // 4. Authenticate (AUTH PLAIN preferred, automatic fallback to AUTH LOGIN)
    const authCapLine =
      ehlo.lines.find((line) => /^250[- ]AUTH\b/i.test(line)) || "";
    const supportsPlain = /\bPLAIN\b/i.test(authCapLine);
    const supportsLogin = /\bLOGIN\b/i.test(authCapLine);

    let authenticated = false;

    if (supportsPlain || !supportsLogin) {
      const plainToken = Buffer.from(
        `\u0000${config.user}\u0000${config.pass}`,
        "utf-8"
      ).toString("base64");

      await conn.writeLine(`AUTH PLAIN ${plainToken}`);
      let authRes = await conn.readResponse();

      if (authRes.code === 334) {
        await conn.writeLine(plainToken);
        authRes = await conn.readResponse();
      }

      if (authRes.code === 235) {
        authenticated = true;
      } else if (!supportsLogin) {
        assertCode(authRes, [235], "AUTH PLAIN");
      }
    }

    if (!authenticated) {
      await conn.writeLine("AUTH LOGIN");
      const userPrompt = await conn.readResponse();
      assertCode(userPrompt, [334], "AUTH LOGIN username prompt");

      await conn.writeLine(Buffer.from(config.user, "utf-8").toString("base64"));
      const passPrompt = await conn.readResponse();
      assertCode(passPrompt, [334], "AUTH LOGIN password prompt");

      await conn.writeLine(Buffer.from(config.pass, "utf-8").toString("base64"));
      const loginRes = await conn.readResponse();
      assertCode(loginRes, [235], "AUTH LOGIN");
    }

    // 5. Envelope Sender (no-reply@hiilbox.com)
    await conn.writeLine(`MAIL FROM:<${fromEmail}>`);
    const mailFromRes = await conn.readResponse();
    assertCode(mailFromRes, [250], "MAIL FROM");

    // 6. Envelope Recipients (support@hiilbox.com, info@hiilbox.com)
    const accepted: string[] = [];
    const recipientErrors: string[] = [];

    for (const recipient of toList) {
      await conn.writeLine(`RCPT TO:<${recipient}>`);
      const rcptRes = await conn.readResponse();
      if (rcptRes.code === 250 || rcptRes.code === 251) {
        accepted.push(recipient);
      } else {
        recipientErrors.push(`${recipient} (${rcptRes.code}: ${rcptRes.message})`);
      }
    }

    if (accepted.length === 0) {
      throw new Error(
        `All recipients were rejected by SMTP server: ${recipientErrors.join("; ")}`
      );
    }

    // 7. Message Body (DATA)
    await conn.writeLine("DATA");
    const dataPrompt = await conn.readResponse();
    assertCode(dataPrompt, [354], "DATA");

    const mimeMessage = buildMimeMessage({
      fromEmail,
      fromName,
      toList: accepted,
      replyToEmail: input.replyToEmail,
      replyToName: input.replyToName,
      subject: input.subject,
      text: input.text,
      html: input.html,
      domain: heloDomain,
    });

    await conn.writeRaw(`${dotStuff(mimeMessage)}\r\n.\r\n`);
    const dataDone = await conn.readResponse();
    assertCode(dataDone, [250], "message delivery");

    // 8. Clean Disconnect
    try {
      await conn.writeLine("QUIT");
      await conn.readResponse();
    } catch {
      // Ignore post-delivery QUIT close races
    }

    return { accepted };
  } finally {
    await conn.close();
  }
}