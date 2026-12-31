"use client";

import * as React from "react";
import QRCode from "qrcode";
import { PikaIcon } from "@pikaicons/react";
import {
  AlertCircleIcon,
  CheckTickCircleIcon,
  DeleteDustbin01Icon,
  QrIcon,
  RefreshIcon,
} from "@pikaicons/core-free";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QrCodeScanner } from "@/components/workspace/qr-code-scanner";
import {
  emptyLanSyncState,
  formatPairingPin,
  isLanSyncNativeAvailable,
  lanSyncCreatePairing,
  lanSyncDefaultRoot,
  lanSyncGetState,
  lanSyncNow,
  lanSyncPair,
  lanSyncRemovePeer,
  lanSyncRenameDevice,
  lanSyncStart,
  listenLanSyncState,
  parseLanSyncQr,
  type LanSyncDiscoveredPeer,
  type LanSyncPairingInfo,
  type LanSyncStateSnapshot,
} from "@/lib/vault-lan-sync-native";

export interface SettingsDeviceSyncPanelProps {
  vaultId: string | null;
  vaultRoot: string | null;
  active?: boolean;
}

function useRemainingSeconds(expiresAtMs: number | null): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!expiresAtMs) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAtMs]);
  if (!expiresAtMs) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - now) / 1000));
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function peerBadgeVariant(state: string): "secondary" | "outline" {
  return state === "connected" || state === "syncing" ? "secondary" : "outline";
}

function peerStateLabel(state: string): string {
  switch (state) {
    case "connected":
      return "Connected";
    case "syncing":
      return "Syncing…";
    case "offline":
      return "Offline";
    default:
      return "Paired";
  }
}

/**
 * Full Device Sync management panel (used both inside Settings → Device Sync and the quick dialog).
 * Always surfaces both the host QR code / 6-digit PIN and the Scan QR / Paste code / Join form.
 */
export function SettingsDeviceSyncPanel({
  vaultId,
  vaultRoot,
  active = true,
}: SettingsDeviceSyncPanelProps) {
  const isNative = isLanSyncNativeAvailable();
  const [resolvedMirror, setResolvedMirror] = React.useState<{
    vaultId: string;
    path: string;
  } | null>(null);
  const [syncState, setSyncState] = React.useState<LanSyncStateSnapshot>(emptyLanSyncState);
  const effectiveVaultRoot =
    vaultRoot || (vaultId && resolvedMirror?.vaultId === vaultId ? resolvedMirror.path : null);

  React.useEffect(() => {
    if (vaultRoot || !isNative || !vaultId) return;
    let mounted = true;
    void lanSyncDefaultRoot(vaultId)
      .then((dir) => {
        if (mounted) setResolvedMirror({ vaultId, path: dir });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isNative, vaultId, vaultRoot]);
  const [pairing, setPairing] = React.useState<LanSyncPairingInfo | null>(null);
  const [qrState, setQrState] = React.useState<{ payload: string; url: string } | null>(null);
  const [selectedPeer, setSelectedPeer] = React.useState<LanSyncDiscoveredPeer | null>(null);
  const [manualAddr, setManualAddr] = React.useState("");
  const [pinInput, setPinInput] = React.useState("");
  const [pasteCode, setPasteCode] = React.useState("");
  const [scannerOpen, setScannerOpen] = React.useState(false);
  const [editingName, setEditingName] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [pairingBusy, setPairingBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [copiedKey, setCopiedKey] = React.useState<"pin" | "code" | null>(null);

  const prevPeerCountRef = React.useRef<number>(0);
  const autoPairedRef = React.useRef<boolean>(false);
  const pinInputRef = React.useRef<HTMLInputElement | null>(null);

  const activePairing = syncState.active_pairing ?? pairing;
  const remainingSec = useRemainingSeconds(activePairing?.expires_at_ms ?? null);
  const qrUrl = activePairing && qrState?.payload === activePairing.qr_payload ? qrState.url : null;

  const generatePairing = React.useCallback(async () => {
    setPairingBusy(true);
    setError(null);
    try {
      if (vaultId && effectiveVaultRoot && syncState.status !== "running") {
        const started = await lanSyncStart(vaultId, effectiveVaultRoot);
        setSyncState(started);
      }
      const info = await lanSyncCreatePairing();
      setPairing(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate pairing QR code.");
    } finally {
      setPairingBusy(false);
    }
  }, [effectiveVaultRoot, syncState.status, vaultId]);

  React.useEffect(() => {
    if (!active || !isNative) return;
    let mounted = true;
    let unlisten: (() => void) | null = null;

    void lanSyncGetState()
      .then((snap) => {
        if (!mounted) return;
        prevPeerCountRef.current = snap.peers.length;
        setSyncState(snap);
        setNameDraft(snap.device_name);
      })
      .catch(() => {});

    void listenLanSyncState((snap) => {
      if (!mounted) return;
      const grew = snap.peers.length > prevPeerCountRef.current;
      prevPeerCountRef.current = snap.peers.length;
      setSyncState(snap);
      if (grew && !snap.active_pairing) {
        setPairing(null);
        setNotice("Device paired and syncing.");
      }
    }).then((fn) => {
      unlisten = fn;
    });

    if (vaultId && effectiveVaultRoot) {
      void lanSyncStart(vaultId, effectiveVaultRoot)
        .then(async (snap) => {
          if (!mounted) return;
          prevPeerCountRef.current = snap.peers.length;
          setSyncState(snap);
          setNameDraft(snap.device_name);
          if (!snap.active_pairing && !autoPairedRef.current) {
            autoPairedRef.current = true;
            try {
              const info = await lanSyncCreatePairing();
              if (mounted) setPairing(info);
            } catch {
              // User can retry via "Generate QR & PIN".
            }
          }
        })
        .catch((err) => {
          if (!mounted) return;
          setError(err instanceof Error ? err.message : "Could not start LAN sync.");
        });
    }

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [active, effectiveVaultRoot, isNative, vaultId]);

  React.useEffect(() => {
    const payload = activePairing?.qr_payload;
    if (!payload) return;
    let cancelled = false;
    void QRCode.toDataURL(payload, {
      width: 440,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrState({ payload, url });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activePairing?.qr_payload]);

  const handlePairSubmit = async (params: { addr: string; pin?: string; qrSecretHex?: string }) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setScannerOpen(false);
    try {
      const next = await lanSyncPair(params);
      prevPeerCountRef.current = next.peers.length;
      setSyncState(next);
      setPinInput("");
      setPasteCode("");
      setSelectedPeer(null);
      setNotice("Device paired and syncing.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setBusy(false);
    }
  };

  const handlePairingCodeString = (raw: string) => {
    const parsed = parseLanSyncQr(raw);
    if (!parsed) {
      setScannerOpen(false);
      setError(
        "That is not a valid Threadboard v2 pairing code (expected TB2:...). Make sure both apps are updated.",
      );
      return;
    }
    if (syncState.device_id && parsed.id === syncState.device_id) {
      setScannerOpen(false);
      setError("Cannot pair a device with itself. Use this code on your other device.");
      return;
    }
    void handlePairSubmit({ addr: parsed.a, qrSecretHex: parsed.s });
  };

  const handleRemovePeer = async (deviceId: string, deviceName: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await lanSyncRemovePeer(deviceId);
      prevPeerCountRef.current = next.peers.length;
      setSyncState(next);
      setNotice(`Removed ${deviceName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not remove ${deviceName}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setError(null);
    if (syncState.peers.length === 0) {
      setNotice("Pair a device first to start syncing.");
      return;
    }
    try {
      await lanSyncNow();
      setNotice("Checking paired devices for changes…");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not trigger sync.");
    }
  };

  const handleSaveDeviceName = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      const next = await lanSyncRenameDevice(trimmed);
      setSyncState(next);
      setEditingName(false);
      setNotice("Device name updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename device.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (kind: "pin" | "code", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard denials.
    }
  };

  if (!isNative) {
    return (
      <div className="rounded-xl border border-border bg-surface/50 p-4 text-xs leading-relaxed text-muted-foreground">
        <p className="font-medium text-foreground">Desktop or mobile app required for LAN sync</p>
        <p className="mt-1.5">
          Direct Wi-Fi discovery, QR/PIN pairing, and encrypted BLAKE3 delta transfers run natively
          in the Threadboard desktop and Android/iOS apps. Open this vault in the app to manage
          paired devices.
        </p>
      </div>
    );
  }

  if (!effectiveVaultRoot) {
    return (
      <div className="rounded-xl border border-border bg-surface/50 p-4 text-xs leading-relaxed text-muted-foreground">
        <p className="font-medium text-foreground">
          {vaultId ? "Preparing Wi-Fi sync folder…" : "No local vault folder selected"}
        </p>
        <p className="mt-1.5">
          {vaultId
            ? "Setting up encrypted LAN sync and scanning your Wi-Fi network for nearby Threadboard devices."
            : "Create or open a local vault on this device to enable Wi-Fi device sync, QR pairing, and automatic encrypted delta transfers."}
        </p>
      </div>
    );
  }

  const unpairedDiscovered = syncState.discovered.filter((d) => !d.already_paired);
  const showActiveQr = Boolean(activePairing && remainingSec > 0);

  return (
    <div className="flex min-w-0 flex-col gap-5 py-4">
      {/* Status & actions strip */}
      <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/80 bg-surface/40 px-3.5 py-3 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant={syncState.status === "running" ? "secondary" : "outline"}>
            {syncState.status === "running" ? "LAN active" : "Starting…"}
          </Badge>
          {syncState.discovery_active ? (
            <span className="text-[11px] text-muted-foreground">Auto-discovery on</span>
          ) : syncState.status === "running" ? (
            <span className="text-[11px] text-muted-foreground">Pair via QR, PIN, or code</span>
          ) : null}
          {syncState.listen_addr && (
            <span className="break-all font-mono text-[11px] text-muted-foreground tabular-nums">
              {syncState.listen_addr}
            </span>
          )}
          {syncState.last_sync_at && (
            <span className="text-[11px] text-muted-foreground tabular-nums">
              · Synced {new Date(syncState.last_sync_at).toLocaleTimeString()}
            </span>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || syncState.status !== "running"}
          onClick={() => void handleSyncNow()}
          className="h-9 w-full gap-1.5 text-xs sm:h-8 sm:w-auto pointer-coarse:min-h-10"
        >
          <PikaIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
          <span>Sync now</span>
        </Button>
      </div>

      {/* This device name */}
      {editingName ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSaveDeviceName();
          }}
        >
          <Input
            aria-label="This device name"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            maxLength={48}
            className="h-9 min-w-[12rem] flex-1 text-xs pointer-coarse:min-h-10"
          />
          <Button
            type="submit"
            size="sm"
            disabled={busy || !nameDraft.trim()}
            className="h-9 pointer-coarse:min-h-10"
          >
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditingName(false);
              setNameDraft(syncState.device_name);
            }}
            className="h-9 pointer-coarse:min-h-10"
          >
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            This device:{" "}
            <strong className="font-medium text-foreground">{syncState.device_name}</strong>{" "}
            <span className="font-mono text-[11px]">
              ({syncState.fingerprint.slice(0, 8) || "—"})
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setNameDraft(syncState.device_name);
              setEditingName(true);
            }}
            className="shrink-0"
          >
            Rename
          </Button>
        </div>
      )}

      {(error || syncState.last_error) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
        >
          <PikaIcon icon={AlertCircleIcon} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 wrap-break-word">{error ?? syncState.last_error}</span>
        </div>
      )}

      {notice && (
        <output className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-3 text-xs text-foreground">
          <PikaIcon
            icon={CheckTickCircleIcon}
            className="size-4 shrink-0 text-brand-purple"
            aria-hidden="true"
          />
          <span>{notice}</span>
        </output>
      )}

      {/* Nearby devices on the same Wi-Fi LAN (auto-discovered via UDP broadcast + mDNS) */}
      <section className="min-w-0 space-y-2">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Nearby on Wi-Fi ({unpairedDiscovered.length})
        </h3>
        {unpairedDiscovered.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/80 bg-surface/30 p-3 text-xs leading-relaxed text-muted-foreground">
            {syncState.status === "running"
              ? "Searching for other Threadboard devices on this Wi-Fi network… Keep Device Sync open on both devices."
              : "Starting local network discovery…"}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {unpairedDiscovered.map((peer) => (
              <div
                key={peer.device_id}
                className="flex flex-col gap-2 rounded-lg border border-brand-purple/35 bg-surface/50 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    <span className="truncate">{peer.device_name}</span>
                    <Badge variant={peer.same_vault ? "secondary" : "outline"}>
                      {peer.same_vault ? "Same vault" : "Ready to pair"}
                    </Badge>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {peer.addr} · {peer.fingerprint.slice(0, 8)}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 w-full shrink-0 sm:w-auto pointer-coarse:min-h-10"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setSelectedPeer(peer);
                    setManualAddr(peer.addr);
                    setPinInput("");
                    setScannerOpen(false);
                    window.setTimeout(() => pinInputRef.current?.focus(), 0);
                  }}
                >
                  Pair
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Always-visible pairing hub: Host QR/PIN + Join/Scan QR */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Host: Show QR code & 6-digit PIN */}
        <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface/40 p-3.5 sm:p-4">
          <div className="space-y-0.5">
            <h3 className="text-[13px] font-semibold text-foreground">Pair a new device</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Scan this QR code or enter the 6-digit PIN on your other device.
            </p>
          </div>

          {showActiveQr && activePairing ? (
            <div className="flex flex-col items-center gap-3">
              {activePairing.addr.startsWith("127.") && (
                <p
                  role="status"
                  className="w-full rounded-lg border border-border bg-muted/60 px-3 py-2 text-center text-[11px] leading-relaxed text-muted-foreground"
                >
                  No Wi-Fi/LAN IP detected ({activePairing.addr}). Connect both devices to the same
                  network, then tap <strong>New code</strong>.
                </p>
              )}

              {qrUrl ? (
                <div className="w-full max-w-[13.5rem] rounded-xl border border-border/60 bg-white p-2.5 shadow-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrUrl}
                    alt="Threadboard device pairing QR code"
                    width={440}
                    height={440}
                    className="block aspect-square h-auto w-full [image-rendering:pixelated]"
                  />
                </div>
              ) : (
                <div className="aspect-square w-full max-w-[13.5rem] animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
              )}

              <div className="flex flex-col items-center gap-1">
                <div className="font-mono text-2xl font-semibold tracking-[0.22em] text-foreground select-all tabular-nums">
                  {formatPairingPin(activePairing.pin)}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                  <span>{activePairing.addr}</span>
                  <span>·</span>
                  <span>Expires in {formatCountdown(remainingSec)}</span>
                </div>
              </div>

              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopy("pin", activePairing.pin)}
                  className="h-9 text-xs sm:h-8 pointer-coarse:min-h-10"
                >
                  {copiedKey === "pin" ? "Copied PIN" : "Copy PIN"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopy("code", activePairing.qr_payload)}
                  className="h-9 text-xs sm:h-8 pointer-coarse:min-h-10"
                >
                  {copiedKey === "code" ? "Copied code" : "Copy code"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pairingBusy}
                  onClick={() => void generatePairing()}
                  className="col-span-2 h-9 text-xs sm:col-span-1 sm:h-8 pointer-coarse:min-h-10"
                >
                  New code
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/80 bg-background/40 p-5 text-center text-xs text-muted-foreground">
              <p>
                {pairingBusy
                  ? "Generating QR code & pairing PIN…"
                  : "Generate a one-time QR code and 6-digit PIN to link another device."}
              </p>
              <Button
                type="button"
                size="sm"
                disabled={pairingBusy || !vaultId || !effectiveVaultRoot}
                onClick={() => void generatePairing()}
                className="h-9 gap-1.5 pointer-coarse:min-h-10"
              >
                <PikaIcon icon={QrIcon} className="size-4" aria-hidden="true" />
                <span>Generate QR &amp; PIN</span>
              </Button>
            </div>
          )}
        </section>

        {/* Join: Scan QR code, enter address + PIN, or paste TB2: code */}
        <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface/40 p-3.5 sm:p-4">
          <div className="space-y-0.5">
            <h3 className="text-[13px] font-semibold text-foreground">
              {selectedPeer ? `Pair with ${selectedPeer.device_name}` : "Join another device"}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Scan the other device&apos;s QR code, enter its address and PIN, or paste its pairing
              code.
            </p>
          </div>

          {scannerOpen ? (
            <QrCodeScanner
              label="Scan pairing QR code"
              expectedPrefix="TB2:"
              onDetected={handlePairingCodeString}
              onCancel={() => setScannerOpen(false)}
            />
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setScannerOpen(true);
                }}
                className="h-9 w-full gap-2 pointer-coarse:min-h-10"
              >
                <PikaIcon icon={QrIcon} className="size-4 text-brand-purple" aria-hidden="true" />
                <span>Scan QR code</span>
              </Button>

              <form
                className="flex flex-col gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const addr = manualAddr.trim();
                  const pin = pinInput.replace(/\D/g, "");
                  if (!addr || pin.length !== 6) return;
                  void handlePairSubmit({ addr, pin });
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="sync-manual-addr" className="text-xs">
                    Host address
                  </Label>
                  <Input
                    id="sync-manual-addr"
                    value={manualAddr}
                    onChange={(e) => setManualAddr(e.target.value)}
                    placeholder="192.168.1.42:51234"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-9 font-mono text-xs pointer-coarse:min-h-10"
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sync-manual-pin" className="text-xs">
                    6-digit PIN
                  </Label>
                  <Input
                    ref={pinInputRef}
                    id="sync-manual-pin"
                    value={pinInput}
                    onChange={(e) =>
                      setPinInput(e.target.value.replace(/[^\d\s]/g, "").slice(0, 7))
                    }
                    inputMode="numeric"
                    placeholder="482 917"
                    autoComplete="off"
                    className="h-9 text-center font-mono text-base tracking-[0.2em] tabular-nums pointer-coarse:min-h-10"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={busy || !manualAddr.trim() || pinInput.replace(/\D/g, "").length !== 6}
                  className="h-9 w-full pointer-coarse:min-h-10"
                >
                  {busy ? "Pairing…" : "Connect with PIN"}
                </Button>
              </form>

              <form
                className="flex items-center gap-2 border-t border-border/60 pt-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!pasteCode.trim()) return;
                  handlePairingCodeString(pasteCode);
                }}
              >
                <Input
                  aria-label="Paste pairing code"
                  value={pasteCode}
                  onChange={(e) => setPasteCode(e.target.value)}
                  placeholder="Or paste TB2:... pairing code"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 min-w-0 flex-1 font-mono text-[11px] pointer-coarse:min-h-10"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={busy || !pasteCode.trim()}
                  className="h-9 shrink-0 pointer-coarse:min-h-10"
                >
                  Pair
                </Button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Paired devices list */}
      <section className="min-w-0 space-y-2">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Paired devices ({syncState.peers.length})
        </h3>
        {syncState.peers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/80 bg-surface/30 p-3 text-xs leading-relaxed text-muted-foreground">
            No paired devices yet. Once paired, devices reconnect automatically whenever both are on
            the same Wi-Fi network.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {syncState.peers.map((peer) => (
              <div
                key={peer.device_id}
                className="flex flex-col gap-2 rounded-lg border border-border bg-surface/35 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium">
                    <span className="truncate">{peer.device_name}</span>
                    <Badge variant={peerBadgeVariant(peer.state)}>
                      {peerStateLabel(peer.state)}
                    </Badge>
                    {peer.files_synced > 0 && (
                      <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                        {peer.files_synced} synced
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {peer.fingerprint.slice(0, 8)}
                    {peer.addr ? ` · ${peer.addr}` : ""}
                    {peer.last_sync_at
                      ? ` · ${new Date(peer.last_sync_at).toLocaleTimeString()}`
                      : ""}
                  </div>
                  {peer.last_error && peer.state === "offline" && (
                    <div className="text-[11px] text-muted-foreground">{peer.last_error}</div>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Remove ${peer.device_name}`}
                  onClick={() => void handleRemovePeer(peer.device_id, peer.device_name)}
                  className="h-8 w-full shrink-0 gap-1.5 text-muted-foreground hover:text-destructive sm:w-auto pointer-coarse:min-h-10"
                >
                  <PikaIcon icon={DeleteDustbin01Icon} className="size-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {syncState.conflicts.length > 0 && (
        <section className="rounded-lg border border-border bg-surface/40 p-3 text-xs">
          <h3 className="font-semibold">
            Conflict copies preserved ({syncState.conflicts.length})
          </h3>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Both versions were kept whenever the same note changed on two devices.
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
            {syncState.conflicts.map((path) => (
              <li key={path} className="font-mono text-[11px] break-all">
                {path}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Encrypted end-to-end with per-peer HKDF-SHA256 + AES-256-GCM session keys and
        Zstd-compressed BLAKE3 delta transfers. Overwritten notes are snapshotted first by version
        history.
      </p>
    </div>
  );
}
