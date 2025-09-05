import crypto from "crypto";

export const runtime = "nodejs";

type EncryptBody = {
  meterId: string;
  plaintextHex: string;
  keyOverride?: string; // optional 16-byte UTF-8 key
};

const IV_STRING = "420#abA%,ZfE79@M";

function deriveKeyFromMeterId(meterId: string): Buffer {
  const keyString = `000000${meterId}`;
  if (keyString.length !== 16) {
    throw new Error("Derived key must be 16 bytes; check meterId length");
  }
  return Buffer.from(keyString, "utf8");
}

function zeroPadToBlock(hex: string, blockSize = 16): string {
  const bytes = Math.ceil(hex.length / 2);
  const rem = bytes % blockSize;
  if (rem === 0) return hex;
  const padBytes = blockSize - rem;
  return hex + "00".repeat(padBytes);
}

export async function POST(req: Request): Promise<Response> {
  let body: EncryptBody;
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const { meterId, plaintextHex, keyOverride } = body;
  if (!meterId || !plaintextHex || plaintextHex.length % 2 !== 0) {
    return new Response("Missing meterId/plaintextHex or invalid hex", { status: 400 });
  }

  try {
    let key: Buffer;
    if (keyOverride && keyOverride.length === 16) {
      key = Buffer.from(keyOverride, "utf8");
    } else {
      key = deriveKeyFromMeterId(meterId);
    }
    const iv = Buffer.from(IV_STRING, "utf8");
    const paddedHex = zeroPadToBlock(plaintextHex, 16);
    const cipher = crypto.createCipheriv("aes-128-cbc", key, iv);
    cipher.setAutoPadding(false);
    const ct = Buffer.concat([cipher.update(Buffer.from(paddedHex, "hex")), cipher.final()]);
    return new Response(JSON.stringify({ encryptedHex: ct.toString("hex") }), { status: 200 });
  } catch (err: unknown) {
    const message = (err instanceof Error) ? err.message : String(err);
    return new Response(JSON.stringify({ error: message }), { status: 500 });
  }
}


