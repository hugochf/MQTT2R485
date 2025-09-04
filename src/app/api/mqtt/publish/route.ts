import mqtt from "mqtt";

export const runtime = "nodejs";

type PublishBody = {
  host: string;
  port: number | string;
  topic: string;
  payloadHex: string;
};

export async function POST(req: Request): Promise<Response> {
  let body: PublishBody;
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const host = body.host?.toString() || "";
  const port = Number(body.port ?? 1883);
  const topic = body.topic?.toString() || "";
  const payloadHex = body.payloadHex?.toString() || "";

  if (!host || !topic || !payloadHex || payloadHex.length % 2 !== 0) {
    return new Response("Missing host/topic/payloadHex or invalid hex", { status: 400 });
  }

  const url = `mqtt://${host}:${port}`;
  const client = mqtt.connect(url, {
    clean: true,
    reconnectPeriod: 0,
    connectTimeout: 10_000,
    protocolVersion: 4,
    protocolId: "MQTT",
  });

  const payload = Buffer.from(payloadHex, "hex");

  const done = new Promise<Response>((resolve) => {
    client.on("connect", () => {
      client.publish(topic, payload, { qos: 1 }, (err) => {
        if (err) {
          resolve(new Response(JSON.stringify({ ok: false, error: err.message }), { status: 500 }));
        } else {
          resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
        }
        try { client.end(true); } catch {}
      });
    });
    client.on("error", (err) => {
      resolve(new Response(JSON.stringify({ ok: false, error: err.message }), { status: 500 }));
      try { client.end(true); } catch {}
    });
  });

  return done;
}


