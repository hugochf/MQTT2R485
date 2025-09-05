"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import mqtt, { MqttClient } from "mqtt";

export default function Home() {
  const [serverAddress, setServerAddress] = useState("34.96.156.219:1883");
  const [meterId, setMeterId] = useState("");
  const [status, setStatus] = useState<
    "disconnected" | "connecting" | "connected" | "error"
  >("disconnected");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<"viewer" | "readings" | "control">("viewer");
  const [keyOverride, setKeyOverride] = useState<string>("");
  const [isReadingBase, setIsReadingBase] = useState(false);
  const [isReadingExt, setIsReadingExt] = useState(false);
  const [isReadingParams, setIsReadingParams] = useState(false);
  const [isSettingUnitAddr, setIsSettingUnitAddr] = useState(false);
  const [isSettingClock, setIsSettingClock] = useState(false);
  const [isSwitchOpenBusy, setIsSwitchOpenBusy] = useState(false);
  const [isSwitchCloseBusy, setIsSwitchCloseBusy] = useState(false);
  const pendingTimersRef = useRef<Record<string, number>>({});

  const startActionTimer = useCallback((action: string, label: string) => {
    // Clear existing
    const existing = pendingTimersRef.current[action];
    if (existing) {
      clearTimeout(existing);
    }
    const id = window.setTimeout(() => {
      setErrorMessage(`No response: ${label}`);
      switch (action) {
        case "readBase": setIsReadingBase(false); break;
        case "readExt": setIsReadingExt(false); break;
        case "readParams": setIsReadingParams(false); break;
        case "writeUnitAddr": setIsSettingUnitAddr(false); break;
        case "setClock": setIsSettingClock(false); break;
        case "switchOpen": setIsSwitchOpenBusy(false); break;
        case "switchClose": setIsSwitchCloseBusy(false); break;
      }
      delete pendingTimersRef.current[action];
    }, 5000);
    pendingTimersRef.current[action] = id;
  }, []);

  const clearActionTimer = useCallback((action: string) => {
    const existing = pendingTimersRef.current[action];
    if (existing) {
      clearTimeout(existing);
      delete pendingTimersRef.current[action];
    }
  }, []);
  type RegRow = { addr: string; desc: string; value: string };
  const createBaseRows = (): RegRow[] => ([
    { addr: "0000–0005", desc: "Meter ID (ASCII)", value: "—" },
    { addr: "0006–000B", desc: "Meter Model (ASCII)", value: "—" },
    { addr: "000C–001B", desc: "QR code string (ASCII)", value: "—" },
    { addr: "001C–001D", desc: "1st phase Voltage (×0.1 V)", value: "—" },
    { addr: "001E–001F", desc: "1st phase Current (÷10000 A, signed)", value: "—" },
    { addr: "0020–0021", desc: "1st phase Frequency (÷100 Hz)", value: "—" },
    { addr: "0022–0023", desc: "1st phase Active Power (÷10000 kW, signed)", value: "—" },
    { addr: "0024–0025", desc: "1st phase Reactive Power (÷10000 kvar, signed)", value: "—" },
    { addr: "0026–0027", desc: "2nd phase Voltage (×0.1 V)", value: "—" },
    { addr: "0028–0029", desc: "2nd phase Current (÷10000 A, signed)", value: "—" },
    { addr: "002A–002B", desc: "2nd phase Frequency (÷100 Hz)", value: "—" },
    { addr: "002C–002D", desc: "2nd phase Active Power (÷10000 kW, signed)", value: "—" },
    { addr: "002E–002F", desc: "2nd phase Reactive Power (÷10000 kvar, signed)", value: "—" },
    { addr: "0040–0041", desc: "Import Energy (÷100 kWh)", value: "—" },
    { addr: "0042–0043", desc: "Export Energy (÷100 kWh)", value: "—" },
    { addr: "0046–0047", desc: "Meter Status bitfield", value: "—" },
  ]);
  const createExtRows = (): RegRow[] => ([
    { addr: "0060–0061", desc: "Reactive Import Energy (÷100 kvarh)", value: "—" },
    { addr: "0062–0063", desc: "Reactive Export Energy (÷100 kvarh)", value: "—" },
    { addr: "0064–0065", desc: "Last 30min max import kW (÷10000)", value: "—" },
    { addr: "0066–0067", desc: "Last 30min max export kW (÷10000)", value: "—" },
    { addr: "0068–0069", desc: "Last 30min max import kvar (÷10000)", value: "—" },
    { addr: "006A–006B", desc: "Last 30min max export kvar (÷10000)", value: "—" },
    { addr: "006C–006D", desc: "Last 30min cumulative import kW (÷10000)", value: "—" },
    { addr: "006E–006F", desc: "Last 30min cumulative export kW (÷10000)", value: "—" },
    { addr: "0070–0071", desc: "Last 30min cumulative import kvar (÷10000)", value: "—" },
    { addr: "0072–0073", desc: "Last 30min cumulative export kvar (÷10000)", value: "—" },
    { addr: "0074–0075", desc: "1L Instantaneous P.F. (active) (÷100)", value: "—" },
    { addr: "0076–0077", desc: "3L Instantaneous P.F. (active) (÷100)", value: "—" },
  ]);
  const [registerRowsBase, setRegisterRowsBase] = useState<RegRow[]>(createBaseRows());
  const [registerRowsExt, setRegisterRowsExt] = useState<RegRow[]>(createExtRows());
  const [slaveAddrHex, setSlaveAddrHex] = useState("50");
  const createParamRows = (): RegRow[] => ([
    { addr: "0000–0001", desc: "Unit Address (4B)", value: "—" },
    { addr: "0002–0003", desc: "Baud rate (4B)", value: "—" },
    { addr: "0004–0005", desc: "Data length (4B)", value: "—" },
    { addr: "0006–0007", desc: "Parity bit (4B)", value: "—" },
    { addr: "0008–0009", desc: "Stop bit (4B)", value: "—" },
    { addr: "000A–000D", desc: "Meter clock Sync (8B)", value: "—" },
    { addr: "000E–000F", desc: "Switch Control (4B)", value: "—" },
    { addr: "0010–0017", desc: "Meter clock Sync (Encrypted, 16B)", value: "—" },
    { addr: "0102–0103", desc: "Daily diagnostic (4B)", value: "—" },
    { addr: "0104–0105", desc: "Sunshine/Temp/Humidity Sensor (4B)", value: "—" },
    { addr: "0106–0107", desc: "Engineer event log (4B)", value: "—" },
    { addr: "0108–0109", desc: "Load limit (4B)", value: "—" },
    { addr: "010A–010B", desc: "Load current (4B)", value: "—" },
    { addr: "010C–010D", desc: "Auto-connect time (4B)", value: "—" },
    { addr: "010E–010F", desc: "Auto-connect count (4B)", value: "—" },
    { addr: "0110–0111", desc: "Auto-connect count clear time (4B)", value: "—" },
    { addr: "0112–0113", desc: "Invert switch trigger level (4B)", value: "—" },
    { addr: "0114–0115", desc: "PCS Monitor Mode (4B)", value: "—" },
  ]);
  const [paramRows, setParamRows] = useState<RegRow[]>(createParamRows());
  const [unitAddrInput, setUnitAddrInput] = useState("");

  const clientRef = useRef<MqttClient | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const topics = useMemo(() => (meterId ? [`${meterId}S2C`, `${meterId}C2S`] : []), [meterId]);

  // Browser decryption helpers (AES-128-CBC, no padding)
  const deriveKeyString = (id: string) => {
    const candidate = keyOverride && keyOverride.length === 16 ? keyOverride : `000000${id}`;
    if (candidate.length !== 16) throw new Error("Key must be 16 bytes");
    return candidate;
  };

  const importKey = useCallback(async (id: string): Promise<CryptoKey> => {
    const keyString = deriveKeyString(id);
    const keyBytes = new TextEncoder().encode(keyString);
    return crypto.subtle.importKey("raw", keyBytes, { name: "AES-CBC", length: 128 }, false, ["encrypt", "decrypt"]);
  }, [keyOverride]);

  const decryptHex = useCallback(async (hex: string, key: CryptoKey): Promise<string> => {
    const ivBytes = new TextEncoder().encode("420#abA%,ZfE79@M");
    const ctBytes = Uint8Array.from(hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
    const pt = await crypto.subtle.decrypt({ name: "AES-CBC", iv: ivBytes }, key, ctBytes);
    const ptBytes = new Uint8Array(pt);
    return Array.from(ptBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  }, []);

  const encryptHex = useCallback(async (hex: string, key: CryptoKey): Promise<string> => {
    const ivBytes = new TextEncoder().encode("420#abA%,ZfE79@M");
    const ptBytes = Uint8Array.from(hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
    const ct = await crypto.subtle.encrypt({ name: "AES-CBC", iv: ivBytes }, key, ptBytes);
    const ctBytes = new Uint8Array(ct);
    return Array.from(ctBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  }, []);

  // Utils for control tab
  const hexToBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
  const bytesToHex = (bytes: Uint8Array): string => Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  const asciiFromBytes = (bytes: Uint8Array): string => new TextDecoder().decode(bytes).replace(/\u0000+$/g, "").trim();

  const crc16Modbus = (bytes: Uint8Array): number => {
    let crc = 0xffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let j = 0; j < 8; j++) {
        const lsb = crc & 0x0001;
        crc >>= 1;
        if (lsb) crc ^= 0xa001;
      }
    }
    return crc & 0xffff;
  };

  const encodeMeterId6Bytes = (id: string): Uint8Array => {
    // Expect like J23Pxxxxxx
    if (id.length < 10) throw new Error("meterId expects 10 characters like J23P000054");
    const j = id[0].charCodeAt(0);
    const yy = id.slice(1, 3);
    const p = id[3].charCodeAt(0);
    const serial = id.slice(4); // 6 digits
    const out = new Uint8Array(6);
    out[0] = j;
    // pack decimal digits as BCD nibble: '23' -> 0x23
    const yyBcd = ((parseInt(yy[0], 10) & 0x0f) << 4) | (parseInt(yy[1], 10) & 0x0f);
    out[1] = yyBcd;
    const serialDigits = serial.padStart(6, "0");
    const bcd = new Uint8Array(3);
    for (let i = 0; i < 3; i++) {
      const hi = parseInt(serialDigits[i * 2], 10) & 0x0f;
      const lo = parseInt(serialDigits[i * 2 + 1], 10) & 0x0f;
      bcd[i] = (hi << 4) | lo;
    }
    out[2] = p;
    out.set(bcd, 3);
    return out;
  };

  const zeroPadHexToBlock = (hex: string, blockSize = 16): string => {
    const bytes = Math.ceil(hex.length / 2);
    const rem = bytes % blockSize;
    if (rem === 0) return hex;
    const padBytes = blockSize - rem;
    return hex + "00".repeat(padBytes);
  };

  const buildReadRequestWrapperHexWith = (start: number, quantity: number): string => {
    const slave = parseInt(slaveAddrHex, 16) & 0xff;
    // RTU: addr, func=0x04, start(2), qty(2), crc(2)
    const rtu = new Uint8Array(6);
    rtu[0] = slave;
    rtu[1] = 0x04;
    rtu[2] = (start >> 8) & 0xff;
    rtu[3] = start & 0xff;
    rtu[4] = (quantity >> 8) & 0xff;
    rtu[5] = quantity & 0xff;
    const crc = crc16Modbus(rtu);
    const rtuFull = new Uint8Array([...rtu, crc & 0xff, (crc >> 8) & 0xff]); // little-endian CRC
    const meterBytes = encodeMeterId6Bytes(meterId);
    const fixed = Uint8Array.from([0x00, 0x03, 0x02, 0x08, 0x01]);
    const len = rtuFull.length & 0xff;
    const wrapper = new Uint8Array(1 + 6 + 5 + 1 + rtuFull.length);
    wrapper[0] = 0x68;
    wrapper.set(meterBytes, 1);
    wrapper.set(fixed, 7);
    wrapper[12] = len;
    wrapper.set(rtuFull, 13);
    return bytesToHex(wrapper);
  };

  const buildReadRequestWrapperHexFunc = (start: number, quantity: number, func: number): string => {
    const slave = parseInt(slaveAddrHex, 16) & 0xff;
    const rtu = new Uint8Array(6);
    rtu[0] = slave;
    rtu[1] = func & 0xff;
    rtu[2] = (start >> 8) & 0xff;
    rtu[3] = start & 0xff;
    rtu[4] = (quantity >> 8) & 0xff;
    rtu[5] = quantity & 0xff;
    const crc = crc16Modbus(rtu);
    const rtuFull = new Uint8Array([...rtu, crc & 0xff, (crc >> 8) & 0xff]);
    const meterBytes = encodeMeterId6Bytes(meterId);
    const fixed = Uint8Array.from([0x00, 0x03, 0x02, 0x08, 0x01]);
    const len = rtuFull.length & 0xff;
    const wrapper = new Uint8Array(1 + 6 + 5 + 1 + rtuFull.length);
    wrapper[0] = 0x68;
    wrapper.set(meterBytes, 1);
    wrapper.set(fixed, 7);
    wrapper[12] = len;
    wrapper.set(rtuFull, 13);
    return bytesToHex(wrapper);
  };

  const buildWriteMultipleRegistersWrapperHex = (start: number, words: number[]): string => {
    const slave = parseInt(slaveAddrHex, 16) & 0xff; // use current unit address (e.g., 0x50)
    const qty = words.length & 0xffff;
    const byteCount = qty * 2;
    const rtu = new Uint8Array(7 + byteCount);
    rtu[0] = slave;
    rtu[1] = 0x10; // Write Multiple Registers
    rtu[2] = (start >> 8) & 0xff;
    rtu[3] = start & 0xff;
    rtu[4] = (qty >> 8) & 0xff;
    rtu[5] = qty & 0xff;
    rtu[6] = byteCount & 0xff;
    for (let i = 0; i < qty; i++) {
      const w = words[i] & 0xffff;
      rtu[7 + i * 2] = (w >> 8) & 0xff; // high byte first per Modbus
      rtu[8 + i * 2] = w & 0xff; // low byte
    }
    const crc = crc16Modbus(rtu.slice(0, 7 + byteCount));
    const rtuFull = new Uint8Array([...rtu, crc & 0xff, (crc >> 8) & 0xff]);
    const meterBytes = encodeMeterId6Bytes(meterId);
    const fixed = Uint8Array.from([0x00, 0x03, 0x02, 0x08, 0x01]);
    const len = rtuFull.length & 0xff;
    const wrapper = new Uint8Array(1 + 6 + 5 + 1 + rtuFull.length);
    wrapper[0] = 0x68;
    wrapper.set(meterBytes, 1);
    wrapper.set(fixed, 7);
    wrapper[12] = len;
    wrapper.set(rtuFull, 13);
    return bytesToHex(wrapper);
  };

  const onSetClockNow = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    try {
      setIsSettingClock(true);
      const now = new Date();
      const offsetMin = now.getTimezoneOffset(); // minutes behind UTC
      let tzQuarters = Math.round(-offsetMin / 15);
      if (tzQuarters > 48) tzQuarters = 48;
      if (tzQuarters < -48) tzQuarters = -48;
      const toBcd = (n: number) => (((Math.floor(n / 10) & 0x0f) << 4) | (n % 10 & 0x0f)) & 0xff;
      const signedByte = (n: number) => (n < 0 ? (256 + n) & 0xff : n & 0xff);
      const yy = toBcd(now.getFullYear() % 100);
      const mm = toBcd(now.getMonth() + 1);
      const dd = toBcd(now.getDate());
      const hh = toBcd(now.getHours());
      const mi = toBcd(now.getMinutes());
      const ss = toBcd(now.getSeconds());
      const tz = signedByte(tzQuarters);
      const b0 = tz, b1 = yy, b2 = mm, b3 = dd, b4 = hh, b5 = mi, b6 = ss, b7 = 0x00;
      const w0 = ((b0 & 0xff) << 8) | (b1 & 0xff);
      const w1 = ((b2 & 0xff) << 8) | (b3 & 0xff);
      const w2 = ((b4 & 0xff) << 8) | (b5 & 0xff);
      const w3 = ((b6 & 0xff) << 8) | (b7 & 0xff);
      const wrapperHex = buildWriteMultipleRegistersWrapperHex(0x000A, [w0, w1, w2, w3]);
      startActionTimer("setClock", "Set time");
      await sendWrapperHex(wrapperHex);
      await onReadParameters();
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      setErrorMessage(message || "Set clock failed");
    } finally {
      clearActionTimer("setClock");
      setIsSettingClock(false);
    }
  }, [meterId, slaveAddrHex]);

  const onSetSwitchOpen = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    try {
      setIsSwitchOpenBusy(true);
      // 0x01000000 → bytes 01 00 00 00 → words [0x0100, 0x0000]
      const wrapperHex = buildWriteMultipleRegistersWrapperHex(0x000E, [0x0100, 0x0000]);
      startActionTimer("switchOpen", "Open switch");
      await sendWrapperHex(wrapperHex);
      await onReadParameters();
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      setErrorMessage(message || "Set switch open failed");
    } finally {
      clearActionTimer("switchOpen");
      setIsSwitchOpenBusy(false);
    }
  }, [meterId, slaveAddrHex]);

  const onSetSwitchClose = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    try {
      setIsSwitchCloseBusy(true);
      // 0x00000000 → bytes 00 00 00 00 → words [0x0000, 0x0000]
      const wrapperHex = buildWriteMultipleRegistersWrapperHex(0x000E, [0x0000, 0x0000]);
      startActionTimer("switchClose", "Close switch");
      await sendWrapperHex(wrapperHex);
      await onReadParameters();
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      setErrorMessage(message || "Set switch close failed");
    } finally {
      clearActionTimer("switchClose");
      setIsSwitchCloseBusy(false);
    }
  }, [meterId, slaveAddrHex]);

  

  const publishEncrypted = async (encryptedHex: string, debugPlainHex: string) => {
    const topic = `${meterId}S2C`;
    if (clientRef.current && !sseRef.current) {
      // WS publish
      try {
        const payload = Uint8Array.from(encryptedHex.match(/.{1,2}/g)!.map((b) => parseInt(b, 16)));
        clientRef.current.publish(topic, payload as unknown as Buffer, { qos: 1 }, (err) => {
          if (err) {
            setErrorMessage(`WS publish failed: ${err.message}`);
          } else {
            setMessages((prev) => [
              ...prev,
              `Published to ${topic}`,
            ]);
          }
        });
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        setErrorMessage(message || "Publish failed");
      }
    } else {
      // TCP via server publish API
      const [host, portPart] = serverAddress.split(":");
      const port = portPart && /^\d+$/.test(portPart) ? Number(portPart) : 1883;
      const res = await fetch("/api/mqtt/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host: host || serverAddress, port, topic, payloadHex: encryptedHex }),
      });
      if (!res.ok) {
        const t = await res.text();
        setErrorMessage(`Publish API failed: ${t}`);
      } else {
        setMessages((prev) => [
          ...prev,
          `Published to ${topic}`,
        ]);
      }
    }
  };

  const sendWrapperHex = useCallback(async (wrapperHex: string) => {
    try {
      // Use server-side canonical encryption (Node crypto) per rule
      const encRes = await fetch("/api/crypto/encrypt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meterId, plaintextHex: wrapperHex, keyOverride: (keyOverride && keyOverride.length === 16) ? keyOverride : undefined }),
      });
      if (!encRes.ok) {
        const t = await encRes.text();
        setErrorMessage(`Encrypt API failed: ${t}`);
        return;
      }
      const { encryptedHex } = await encRes.json();
      await publishEncrypted(encryptedHex, wrapperHex);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      setErrorMessage(message || "Build/Send failed");
    }
  }, [meterId, publishEncrypted]);

  const onSendReadBase = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    setIsReadingBase(true);
    try {
      const wrapperHex = buildReadRequestWrapperHexWith(0x0000, 0x0048);
      startActionTimer("readBase", "Read 0000–0047");
      await sendWrapperHex(wrapperHex);
    } finally {
      clearActionTimer("readBase");
      setIsReadingBase(false);
    }
  }, [meterId, sendWrapperHex, slaveAddrHex]);

  const onSendReadExtended = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    setIsReadingExt(true);
    try {
      const wrapperHex = buildReadRequestWrapperHexWith(0x0060, 0x0018);
      startActionTimer("readExt", "Read 0060–0077");
      await sendWrapperHex(wrapperHex);
    } finally {
      clearActionTimer("readExt");
      setIsReadingExt(false);
    }
  }, [meterId, sendWrapperHex, slaveAddrHex]);

  const onReadParameters = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    setIsReadingParams(true);
    try {
      // Two chunks for parameters using function 0x03
      startActionTimer("readParams", "Read parameters");
      const w1 = buildReadRequestWrapperHexFunc(0x0000, 0x0018, 0x03);
      const w2 = buildReadRequestWrapperHexFunc(0x0102, 0x0014, 0x03);
      await sendWrapperHex(w1);
      await sendWrapperHex(w2);
    } finally {
      clearActionTimer("readParams");
      setIsReadingParams(false);
    }
  }, [meterId, sendWrapperHex, slaveAddrHex]);

  const onSetUnitAddress = useCallback(async () => {
    if (!meterId) { setErrorMessage("Please enter meter ID"); return; }
    const v = Number(unitAddrInput);
    if (!Number.isInteger(v) || v < 0 || v > 255) {
      setErrorMessage("Unit Address must be 0-255");
      return;
    }
    setIsSettingUnitAddr(true);
    try {
      // Write 0x0000–0x0001: want data bytes 51 00 00 00 for VV=0x51 → Word0=0x5100, Word1=0x0000
      const word0 = (v & 0x00ff) << 8; // hi byte = VV, lo byte = 00
      const wrapperHex = buildWriteMultipleRegistersWrapperHex(0x0000, [word0, 0x0000]);
      startActionTimer("writeUnitAddr", "Set unit address");
      await sendWrapperHex(wrapperHex);
      await onReadParameters();
    } finally {
      clearActionTimer("writeUnitAddr");
      setIsSettingUnitAddr(false);
    }
  }, [meterId, unitAddrInput, sendWrapperHex, onReadParameters, slaveAddrHex]);

  const parseAndSetRegisters = useCallback((topicStr: string, decryptedHex: string) => {
    try {
      if (!topicStr.endsWith("C2S")) return;
      // header: 2 bytes type (4 hex), 6 bytes meter (12 hex), 2 bytes length (4 hex)
      if (decryptedHex.length < 4 + 12 + 4 + 4) return;
      const type = decryptedHex.slice(0, 4);
      if (type !== "6c00") return;
      const lenHex = decryptedHex.slice(16, 20);
      const rtuLen = parseInt(lenHex, 16);
      const rtuStart = 20;
      const rtuEnd = rtuStart + (rtuLen * 2);
      if (decryptedHex.length < rtuEnd) return;
      const rtuHex = decryptedHex.slice(rtuStart, rtuEnd);
      // RTU: addr(1) func(1) byteCount(1) data(N) crc(2) but byteCount present in example as 0x90
      const addr = parseInt(rtuHex.slice(0, 2), 16);
      const func = parseInt(rtuHex.slice(2, 4), 16);
      const byteCount = parseInt(rtuHex.slice(4, 6), 16);
      const dataHex = rtuHex.slice(6, 6 + byteCount * 2);
      const data = hexToBytes(dataHex);

      // Determine base register of this payload based on requested ranges
      let baseReg = 0x0000;
      if (func === 0x04) {
        baseReg = byteCount >= 0x90 ? 0x0000 : byteCount >= 0x30 ? 0x0060 : 0x0000;
      } else if (func === 0x03) {
        baseReg = byteCount === 0x30 ? 0x0000 : byteCount === 0x28 ? 0x0102 : 0x0000;
      }
      const readU16AtAbs = (absReg: number): number => {
        const rel = absReg - baseReg;
        const i = rel * 2;
        if (i < 0 || i + 1 >= data.length) return 0;
        return (data[i] | (data[i + 1] << 8)) >>> 0;
      };
      const readS32AtAbs = (absReg: number): number => {
        const lo = readU16AtAbs(absReg);
        const hi = readU16AtAbs(absReg + 1);
        const val = (hi << 16) | lo;
        return (val & 0x80000000) ? -((~val + 1) >>> 0) : val;
      };
      const readU32AtAbs = (absReg: number): number => {
        const lo = readU16AtAbs(absReg);
        const hi = readU16AtAbs(absReg + 1);
        return ((hi << 16) | lo) >>> 0;
      };

      if (func === 0x04 && byteCount >= 0x90) {
        const rows: Array<{ addr: string; desc: string; value: string }> = createBaseRows();
        const asciiFromRange = (startReg: number, countRegs: number) => asciiFromBytes(data.slice(startReg * 2, (startReg + countRegs) * 2));

        rows[0].value = asciiFromRange(0x0000 - baseReg, 6);
        rows[1].value = asciiFromRange(0x0006 - baseReg, 6);
        rows[2].value = asciiFromRange(0x000C - baseReg, 16);

        const v1lo = readU16AtAbs(0x001C);
        const v1Invalid = v1lo === 0xfffe;
        rows[3].value = v1Invalid ? "Invalid (0x0000FFFE)" : `${(v1lo / 10).toFixed(1)} V`;
        const c1 = readS32AtAbs(0x001E);
        rows[4].value = `${(c1 / 10000).toFixed(4)} A`;
        const f1lo = readU16AtAbs(0x0020);
        rows[5].value = `${(f1lo / 100).toFixed(2)} Hz`;
        const p1 = readS32AtAbs(0x0022);
        rows[6].value = `${(p1 / 10000).toFixed(4)} kW`;
        const q1 = readS32AtAbs(0x0024);
        rows[7].value = `${(q1 / 10000).toFixed(4)} kvar`;

        const v2lo = readU16AtAbs(0x0026);
        const v2Invalid = v2lo === 0xfffe;
        rows[8].value = v2Invalid ? "Invalid (0x0000FFFE)" : `${(v2lo / 10).toFixed(1)} V`;
        const c2 = readS32AtAbs(0x0028);
        rows[9].value = `${(c2 / 10000).toFixed(4)} A`;
        const f2lo = readU16AtAbs(0x002A);
        rows[10].value = `${(f2lo / 100).toFixed(2)} Hz`;
        const p2 = readS32AtAbs(0x002C);
        rows[11].value = `${(p2 / 10000).toFixed(4)} kW`;
        const q2 = readS32AtAbs(0x002E);
        rows[12].value = `${(q2 / 10000).toFixed(4)} kvar`;

        const imp = readU32AtAbs(0x0040);
        rows[13].value = `${(imp / 100).toFixed(2)} kWh`;
        const exp = readU32AtAbs(0x0042);
        rows[14].value = `${(exp / 100).toFixed(2)} kWh`;
        const status = readU32AtAbs(0x0046);
        rows[15].value = `0x${status.toString(16).padStart(8, "0")}`;

        setRegisterRowsBase(rows);
        setActiveTab("readings");
      } else if (func === 0x04 && byteCount >= 0x30) {
        const rows: Array<{ addr: string; desc: string; value: string }> = createExtRows();
        const ri = readU32AtAbs(0x0060);
        rows[0].value = `${(ri / 100).toFixed(2)} kvarh`;
        const re = readU32AtAbs(0x0062);
        rows[1].value = `${(re / 100).toFixed(2)} kvarh`;
        const l30_imp_kw = readS32AtAbs(0x0064);
        rows[2].value = `${(l30_imp_kw / 10000).toFixed(4)} kW`;
        const l30_exp_kw = readS32AtAbs(0x0066);
        rows[3].value = `${(l30_exp_kw / 10000).toFixed(4)} kW`;
        const l30_imp_kvar = readS32AtAbs(0x0068);
        rows[4].value = `${(l30_imp_kvar / 10000).toFixed(4)} kvar`;
        const l30_exp_kvar = readS32AtAbs(0x006A);
        rows[5].value = `${(l30_exp_kvar / 10000).toFixed(4)} kvar`;
        const l30_cum_imp_kw = readS32AtAbs(0x006C);
        rows[6].value = `${(l30_cum_imp_kw / 10000).toFixed(4)} kW`;
        const l30_cum_exp_kw = readS32AtAbs(0x006E);
        rows[7].value = `${(l30_cum_exp_kw / 10000).toFixed(4)} kW`;
        const l30_cum_imp_kvar = readS32AtAbs(0x0070);
        rows[8].value = `${(l30_cum_imp_kvar / 10000).toFixed(4)} kvar`;
        const l30_cum_exp_kvar = readS32AtAbs(0x0072);
        rows[9].value = `${(l30_cum_exp_kvar / 10000).toFixed(4)} kvar`;
        const pf1u = readU32AtAbs(0x0074);
        if (pf1u === 0xffffffff) {
          rows[10].value = "N/A (sentinel)";
        } else {
          const pf1 = readS32AtAbs(0x0074);
          rows[10].value = `${(pf1 / 100).toFixed(2)}`;
        }
        const pf3u = readU32AtAbs(0x0076);
        if (pf3u === 0xffffffff) {
          rows[11].value = "N/A (sentinel)";
        } else {
          const pf3 = readS32AtAbs(0x0076);
          rows[11].value = `${(pf3 / 100).toFixed(2)}`;
        }

        setRegisterRowsExt(rows);
        setActiveTab("readings");
      } else if (func === 0x03 && (byteCount === 0x30 || byteCount === 0x28)) {
        // Parameter registers: update only the range present in this chunk; preserve others
        const readU32 = (r: number) => readU32AtAbs(r);
        const readRawHex = (start: number, bytes: number) => {
          const rel = (start - baseReg) * 2;
          const slice = data.slice(rel, rel + bytes);
          return bytesToHex(slice);
        };
        const readRawBytes = (start: number, bytes: number) => {
          const rel = (start - baseReg) * 2;
          return data.slice(rel, rel + bytes);
        };
        const mapBaud = (v: number) => ({1:"2400",2:"4800",3:"9600",4:"19200"}[v] || String(v));
        const mapDataLen = (v: number) => (v === 7 || v === 8) ? String(v) : String(v);
        const mapParity = (v: number) => ({0:"None",1:"Odd",2:"Even"}[v] || String(v));
        const mapStop = (v: number) => (v === 1 || v === 2) ? String(v) : String(v);
        const bool01 = (v: number) => (v ? "disable" : "enable");
        const bool10 = (v: number) => (v ? "enable" : "disable");
        const mapPcsMode = (v: number) => (v === 0 ? "Direct Access" : v === 1 ? "Delta Pcs Monitor" : v === 2 ? "Omron Pcs Monitor" : String(v));
        const bcdToInt = (b: number) => ((b >> 4) & 0xf) * 10 + (b & 0xf);
        const formatClock = (buf: Uint8Array): string => {
          if (buf.length < 8) return "—";
          let tz = buf[0];
          if (tz > 127) tz = tz - 256;
          const yy = 2000 + bcdToInt(buf[1]);
          const mm = bcdToInt(buf[2]);
          const dd = bcdToInt(buf[3]);
          const hh = bcdToInt(buf[4]);
          const mi = bcdToInt(buf[5]);
          const ss = bcdToInt(buf[6]);
          const pad = (n: number) => String(n).padStart(2, "0");
          return `${yy}-${pad(mm)}-${pad(dd)} ${pad(hh)}:${pad(mi)}:${pad(ss)} (TZ ${tz >= 0 ? "+" : ""}${tz})`;
        };

        setParamRows((prev) => {
          const rows = prev.length ? [...prev] : createParamRows();
          if (baseReg === 0x0000 && byteCount === 0x30) {
            rows[0].value = `0x${readU32(0x0000).toString(16).padStart(8,"0")}`;
            rows[1].value = mapBaud(readU32(0x0002));
            rows[2].value = mapDataLen(readU32(0x0004));
            rows[3].value = mapParity(readU32(0x0006));
            rows[4].value = mapStop(readU32(0x0008));
            {
              const bytes = readRawBytes(0x000A, 8);
              rows[5].value = formatClock(bytes);
            }
            rows[6].value = `0x${readRawHex(0x000E, 4)}`;
            {
              const bytes = readRawBytes(0x0010, 16);
              // try to parse first 8 bytes as clock format
              const dt = formatClock(bytes.slice(0, 8));
              rows[7].value = dt;
            }
          }
          if (baseReg === 0x0102 && byteCount === 0x28) {
            rows[8].value = bool01(readU32(0x0102));
            rows[9].value = bool10(readU32(0x0104));
            rows[10].value = bool10(readU32(0x0106));
            rows[11].value = bool10(readU32(0x0108));
            rows[12].value = `${readU32(0x010A) & 0xff} A`;
            rows[13].value = `${readU32(0x010C)} s`;
            rows[14].value = `${readU32(0x010E)} times`;
            rows[15].value = `${readU32(0x0110)} min`;
            rows[16].value = bool10(readU32(0x0112));
            rows[17].value = mapPcsMode(readU32(0x0114));
          }
          return rows;
        });
        setActiveTab("control");
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  const disconnect = useCallback(() => {
    if (clientRef.current) {
      try {
        clientRef.current.end(true);
      } catch (_) {}
      clientRef.current = null;
    }
    if (sseRef.current) {
      try {
        sseRef.current.close();
      } catch (_) {}
      sseRef.current = null;
    }
    setStatus("disconnected");
  }, []);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  const handleConnect = useCallback(() => {
    setErrorMessage(null);
    setMessages([]);

    if (!serverAddress) {
      setErrorMessage("Please enter MQTT server address");
      return;
    }
    if (!meterId) {
      setErrorMessage("Please enter meter ID");
      return;
    }

    setStatus("connecting");

    const isWs = serverAddress.startsWith("ws") || serverAddress.startsWith("wss");
    if (isWs) {
      const client = mqtt.connect(serverAddress, {
        reconnectPeriod: 2000,
        connectTimeout: 10_000,
        clean: true,
        protocolVersion: 4, // MQTT 3.1.1
        protocolId: "MQTT",
      });
      clientRef.current = client;

      client.on("connect", () => {
        setStatus("connected");
        if (topics.length === 0) return;
        client.subscribe(topics as unknown as string[], (err) => {
          if (err) {
            setErrorMessage(`Subscribe failed: ${err.message}`);
          } else {
            setMessages((prev) => [
              ...prev,
              ...topics.map((t) => `Subscribed to ${t}`),
            ]);
          }
        });
      });
      client.on("reconnect", () => setStatus("connecting"));
      client.on("message", async (_topic, payload) => {
        try {
          const key = await importKey(meterId);
          const rawHex = Buffer.isBuffer(payload)
            ? (payload as Buffer).toString("hex")
            : Array.from(new Uint8Array(payload as ArrayBuffer))
                .map((b) => b.toString(16).padStart(2, "0")).join("");
          const decryptedHex = await decryptHex(rawHex, key);
          setMessages((prev) => [...prev, `${_topic}: ${decryptedHex}`]);
          parseAndSetRegisters(_topic, decryptedHex);
        } catch (err) {
          setMessages((prev) => [...prev, `${_topic}: [decrypt error]`]);
        }
      });
      client.on("error", (err) => { setStatus("error"); setErrorMessage(err.message); });
      client.on("close", () => setStatus("disconnected"));
      return;
    }

    // SSE fallback via server-side proxy: expects host:port in serverAddress
    const [host, portPart] = serverAddress.split(":");
    const port = portPart && /^\d+$/.test(portPart) ? portPart : "1883";
    const params = new URLSearchParams({ host: host || serverAddress, port, meterId, protocolVersion: "4" });
    const url = `/api/mqtt?${params.toString()}`;
    const es = new EventSource(url);
    sseRef.current = es;

    es.addEventListener("status", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data as string);
        if (data.status === "connected" || data.status === "subscribed") {
          setStatus("connected");
          if (Array.isArray(data.topics)) {
            setMessages((prev) => [
              ...prev,
              ...data.topics.map((t: string) => `Subscribed to ${t}`),
            ]);
          } else if (data.topic) {
            setMessages((prev) => [...prev, `Subscribed to ${data.topic}`]);
          }
        } else if (data.status === "disconnected") {
          setStatus("disconnected");
        } else if (data.status === "connecting") {
          setStatus("connecting");
        }
      } catch (_) {}
    });

    es.addEventListener("error", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data as string);
        setErrorMessage(data.error || "SSE error");
        setStatus("error");
      } catch (_) {
        setErrorMessage("SSE connection error");
        setStatus("error");
      }
    });

    es.onmessage = (e) => {
      try {
        const { topic: t, decryptedHex } = JSON.parse(e.data);
        setMessages((prev) => [...prev, `${t}: ${decryptedHex}`]);
        parseAndSetRegisters(t, decryptedHex);
      } catch (_) {
        setMessages((prev) => [...prev, e.data]);
      }
    };
  }, [meterId, serverAddress, topics]);

  return (
    <div className="min-h-screen p-6 sm:p-10">
      <div className="max-w-3xl mx-auto w-full flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">MQTT Tools</h1>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">MQTT Server WebSocket URL</label>
            <input
              className="border rounded px-3 py-2"
              placeholder="ws://host:port[/path] or wss://host:port[/path]"
              value={serverAddress}
              onChange={(e) => setServerAddress(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">Meter ID</label>
            <input
              className="border rounded px-3 py-2"
              placeholder="e.g. J23P000047"
              value={meterId}
              onChange={(e) => setMeterId(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">AES Key (16 chars)</label>
            <input
              className="border rounded px-3 py-2"
              placeholder="default: 000000 + meterId"
              value={keyOverride}
              onChange={(e) => setKeyOverride(e.target.value)}
            />
          </div>
          
        </div>

        <div className="flex gap-3 items-center">
          <button
            className="rounded bg-black text-white px-4 py-2 disabled:opacity-50"
            onClick={handleConnect}
            disabled={status === "connecting" || status === "connected"}
          >
            {status === "connecting" ? "Connecting..." : "Connect"}
          </button>
          <button
            className="rounded border px-4 py-2"
            onClick={disconnect}
            disabled={status !== "connected" && status !== "connecting"}
          >
            Disconnect
          </button>
          <div className="text-sm">
            <span className="font-medium">Status:</span> {status}
            {topics.length > 0 ? ` | Topics: ${topics.join(", ")}` : null}
          </div>
        </div>

        {/* Tabs */}
        <div className="border-b flex gap-4">
          <button
            className={`px-3 py-2 text-sm ${activeTab === "viewer" ? "border-b-2 border-black font-medium" : "text-gray-600"}`}
            onClick={() => setActiveTab("viewer")}
          >
            MQTT Message Viewer
          </button>
          <button
            className={`px-3 py-2 text-sm ${activeTab === "readings" ? "border-b-2 border-black font-medium" : "text-gray-600"}`}
            onClick={() => setActiveTab("readings")}
          >
            Submeter readings
          </button>
          <button
            className={`px-3 py-2 text-sm ${activeTab === "control" ? "border-b-2 border-black font-medium" : "text-gray-600"}`}
            onClick={() => setActiveTab("control")}
          >
            Submeter control
          </button>
        </div>

        {/* Tab content */}
        {activeTab === "viewer" ? (
          <div className="border rounded p-3 h-[50vh] overflow-auto bg-white">
            {errorMessage ? (
              <div className="text-red-600 text-sm mb-2">{errorMessage}</div>
            ) : null}
            {messages.length === 0 ? (
              <div className="text-sm text-gray-500">No messages yet.</div>
            ) : (
              <ul className="space-y-1 text-sm">
                {messages.map((m, i) => (
                  <li key={i} className="whitespace-pre-wrap break-words">
                    {m}
                  </li>
                ))}
              </ul>
            )}
            <div ref={logEndRef} />
          </div>
        ) : activeTab === "readings" ? (
          <div className="border rounded p-6 bg-white text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
              <div className="flex flex-col gap-1">
                <label className="text-sm font-medium">Slave address (hex)</label>
                <input
                  className="border rounded px-3 py-2"
                  value={slaveAddrHex}
                  onChange={(e) => setSlaveAddrHex(e.target.value)}
                />
              </div>
            </div>

            <div className="overflow-auto">
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2">
                  <div className="font-medium">Instant Data (0000–0047)</div>
                  <button
                    className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                    onClick={onSendReadBase}
                    disabled={!meterId || status === "disconnected" || isReadingBase}
                  >
                    {isReadingBase ? "Reading…" : "Read 0000–0047"}
                  </button>
                </div>
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="py-2 pr-4">Address(es)</th>
                      <th className="py-2 pr-4">Description</th>
                      <th className="py-2">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {registerRowsBase.length === 0 ? (
                      <tr><td colSpan={3} className="py-3 text-gray-500">No data loaded.</td></tr>
                    ) : (
                      registerRowsBase.map((r, i) => (
                        <tr key={`b-${i}`} className="border-b last:border-b-0">
                          <td className="py-2 pr-4 font-mono">{r.addr}</td>
                          <td className="py-2 pr-4">{r.desc}</td>
                          <td className="py-2">{r.value}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="font-medium">Extended Instant Data (0060–0077)</div>
                  <button
                    className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                    onClick={onSendReadExtended}
                    disabled={!meterId || status === "disconnected" || isReadingExt}
                  >
                    {isReadingExt ? "Reading…" : "Read 0060–0077"}
                  </button>
                </div>
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="py-2 pr-4">Address(es)</th>
                      <th className="py-2 pr-4">Description</th>
                      <th className="py-2">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {registerRowsExt.length === 0 ? (
                      <tr><td colSpan={3} className="py-3 text-gray-500">No data loaded.</td></tr>
                    ) : (
                      registerRowsExt.map((r, i) => (
                        <tr key={`e-${i}`} className="border-b last:border-b-0">
                          <td className="py-2 pr-4 font-mono">{r.addr}</td>
                          <td className="py-2 pr-4">{r.desc}</td>
                          <td className="py-2">{r.value}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="border rounded p-6 bg-white text-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="font-medium">Submeter Parameters</div>
              <button
                className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                onClick={onReadParameters}
                disabled={!meterId || status === "disconnected" || isReadingParams}
              >
                {isReadingParams ? "Reading…" : "Read parameters"}
              </button>
            </div>
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2 pr-4">Address(es)</th>
                  <th className="py-2 pr-4">Description</th>
                  <th className="py-2">Value</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {paramRows.map((r, i) => (
                  <tr key={`p-${i}`} className="border-b last:border-b-0">
                    <td className="py-2 pr-4 font-mono">{r.addr}</td>
                    <td className="py-2 pr-4">{r.desc}</td>
                    <td className="py-2">{r.value}</td>
                    <td className="py-2 text-right">
                      {i === 0 ? (
                        <div className="flex items-center gap-2 justify-end">
                          <input
                            className="border rounded px-2 py-1 w-24"
                            placeholder="0-255"
                            value={unitAddrInput}
                            onChange={(e) => setUnitAddrInput(e.target.value)}
                          />
                          <button
                            className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                            onClick={onSetUnitAddress}
                            disabled={!meterId || status === "disconnected" || isSettingUnitAddr}
                          >
                            {isSettingUnitAddr ? "Setting…" : "Set"}
                          </button>
                        </div>
                      ) : i === 5 ? (
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                            onClick={onSetClockNow}
                            disabled={!meterId || status === "disconnected" || isSettingClock}
                          >
                            {isSettingClock ? "Setting…" : "Set time to now"}
                          </button>
                        </div>
                      ) : i === 6 ? (
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                            onClick={onSetSwitchOpen}
                            disabled={!meterId || status === "disconnected" || isSwitchOpenBusy}
                          >
                            {isSwitchOpenBusy ? "Opening…" : "Open"}
                          </button>
                          <button
                            className="rounded bg-black text-white px-3 py-1.5 text-sm disabled:opacity-50"
                            onClick={onSetSwitchClose}
                            disabled={!meterId || status === "disconnected" || isSwitchCloseBusy}
                          >
                            {isSwitchCloseBusy ? "Closing…" : "Close"}
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
