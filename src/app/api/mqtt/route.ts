import mqtt from "mqtt";
import crypto from "crypto";

export const runtime = "nodejs";

function sseFormat(event: string | null, data: string) {
  const eventLine = event ? `event: ${event}\n` : "";
  return new TextEncoder().encode(`${eventLine}data: ${data}\n\n`);
}

const IV_STRING = "420#abA%,ZfE79@M";

function deriveKeyFromMeterId(meterId: string): Buffer {
  const keyString = `000000${meterId}`;
  if (keyString.length !== 16) {
    throw new Error("Derived key must be 16 bytes; check meterId length");
  }
  return Buffer.from(keyString, "utf8");
}

function decryptAes128CbcNoPadding(hexCiphertext: string, key: Buffer, iv: Buffer): string {
  const decipher = crypto.createDecipheriv("aes-128-cbc", key, iv);
  decipher.setAutoPadding(false);
  const ciphertext = Buffer.from(hexCiphertext, "hex");
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("hex");
}

export async function GET(req: Request): Promise<Response> {
  const { searchParams } = new URL(req.url);
  const host = searchParams.get("host") || "";
  const port = Number(searchParams.get("port") || "1883");
  const meterId = searchParams.get("meterId") || "";
  const explicitTopic = searchParams.get("topic") || "";
  const protocolVersionParam = Number(searchParams.get("protocolVersion") || "4");

  const topics = (() => {
    if (explicitTopic) return [explicitTopic];
    if (meterId) return [`${meterId}S2C`, `${meterId}C2S`];
    return [] as string[];
  })();
  if (!host || topics.length === 0) {
    return new Response("Missing required params: host and meterId/topic", { status: 400 });
  }

  const protocolVersion = protocolVersionParam === 3 ? 3 : 4; // 3.1 or 3.1.1
  const protocolId = protocolVersion === 3 ? "MQIsdp" : "MQTT";

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const url = `mqtt://${host}:${port}`;
      const client = mqtt.connect(url, {
        clean: true,
        reconnectPeriod: 0, // SSE keeps a single session; let browser reconnect instead
        connectTimeout: 10_000,
        protocolVersion,
        protocolId,
      });

      const send = (event: string | null, payload: unknown) => {
        try {
          controller.enqueue(sseFormat(event, JSON.stringify(payload)));
        } catch (_) {}
      };

      client.on("connect", () => {
        send("status", { status: "connected" });
        client.subscribe(topics as unknown as string[], (err) => {
          if (err) {
            send("error", { error: `Subscribe failed: ${err.message}` });
          } else {
            send("status", { status: "subscribed", topics });
          }
        });
      });

      client.on("message", (msgTopic, payload) => {
        try {
          const rawHex = Buffer.isBuffer(payload)
            ? payload.toString("hex")
            : Buffer.from(payload as Buffer).toString("hex");
          const key = deriveKeyFromMeterId(meterId);
          const iv = Buffer.from(IV_STRING, "utf8");
          const decryptedHex = decryptAes128CbcNoPadding(rawHex, key, iv);
          send(null, { topic: msgTopic, decryptedHex, rawHex });
        } catch (err: unknown) {
          const message = (err instanceof Error) ? err.message : String(err);
          send("error", { error: `Decrypt error: ${message}` });
        }
      });

      client.on("error", (err) => {
        send("error", { error: err.message });
      });

      client.on("close", () => {
        send("status", { status: "disconnected" });
        try { controller.close(); } catch (_) {}
      });

      const abort = () => {
        try { client.end(true); } catch (_) {}
      };

      // Close when client disconnects
      const signal: AbortSignal | undefined = (req as unknown as { signal?: AbortSignal }).signal;
      if (signal) {
        if (signal.aborted) abort();
        signal.addEventListener("abort", abort);
      }

      // Initial hello
      send("status", { status: "connecting", topics });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      // Same-origin by default; adjust if needed
    },
  });
}


