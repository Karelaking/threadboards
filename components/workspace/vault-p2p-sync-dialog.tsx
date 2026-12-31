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

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { QrCodeScanner } from "@/components/workspace/qr-code-scanner";
import {
  emptyLanSyncState,
  formatPairingPin,
  isLanSyncNativeAvailable,
  lanSyncCancelPairing,
  lanSyncCreatePairing,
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

interface VaultP2PSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vaultId: string | null;
  vaultRoot: string | null;
}

type ViewMode = "overview" | "host-pair" | "join-pair";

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

export function VaultP2PSyncDialog({
  open,
  onOpenChange,
  vaultId,
  vaultRoot,
}: VaultP2PSyncDialogProps) {
  const isNative = isLanSyncNativeAvailable();
  const [syncState, setSyncState] = React.useState<LanSyncStateSnapshot>(emptyLanSyncState);
  const [mode, setMode] = React.useState<ViewMode>("overview");
  const [pairing, setPairing] = React.useState<LanSyncPairingInfo | null>(null);
  const [qrState, setQrState] = React.useState<{ payload: string; url: string } | null>(null);
  const [selectedPeer, setSelectedPeer] = React.useState<LanSyncDiscoveredPeer | null>(null);
  const [manualAddr, setManualAddr] = React.useState("");
  const [pinInput, setPinInput] = React.useState("");
  const [scannerOpen, setScannerOpen] = React.useState(false);
  const [editingName, setEditingName] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [copiedPin, setCopiedPin] = React.useState(false);

  const prevPeerCountRef = React.useRef<number>(0);
  const activePairing = syncState.active_pairing ?? pairing;
  const remainingSec = useRemainingSeconds(
    mode === "host-pair" ? (activePairing?.expires_at_ms ?? null) : null,
  );
  const qrUrl = activePairing && qrState?.payload === activePairing.qr_payload ? qrState.url : null;

  React.useEffect(() => {
    if (!open || !isNative) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    void lanSyncGetState()
      .then((snap) => {
        if (!active) return;
        prevPeerCountRef.current = snap.peers.length;
        setSyncState(snap);
        setNameDraft(snap.device_name);
      })
      .catch(() => {});

    void listenLanSyncState((snap) => {
      if (!active) return;
      const grew = snap.peers.length > prevPeerCountRef.current;
      prevPeerCountRef.current = snap.peers.length;
      setSyncState(snap);
      if (grew && !snap.active_pairing) {
        setPairing(null);
        setMode("overview");
        setNotice("Device paired and syncing.");
      }
    }).then((fn) => {
      unlisten = fn;
    });

    if (vaultId && vaultRoot) {
      void lanSyncStart(vaultId, vaultRoot)
        .then((snap) => {
          if (!active) return;
          prevPeerCountRef.current = snap.peers.length;
          setSyncState(snap);
          setNameDraft(snap.device_name);
        })
        .catch((err) => {
          if (!active) return;
          setError(err instanceof Error ? err.message : "Could not start LAN sync.");
        });
    }

    return () => {
      active = false;
      unlisten?.();
    };
  }, [open, isNative, vaultId, vaultRoot]);

  React.useEffect(() => {
    const payload = activePairing?.qr_payload;
    if (!payload || mode !== "host-pair") return;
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
  }, [activePairing?.qr_payload, mode]);

  const resetToOverview = React.useCallback(
    (cancelActiveHostPairing = true) => {
      if (cancelActiveHostPairing && isNative && mode === "host-pair") {
        void lanSyncCancelPairing().catch(() => {});
      }
      setMode("overview");
      setPairing(null);
      setQrState(null);
      setSelectedPeer(null);
      setManualAddr("");
      setPinInput("");
      setScannerOpen(false);
      setError(null);
      setCopiedPin(false);
    },
    [isNative, mode],
  );

  const handleStartHosting = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (vaultId && vaultRoot && syncState.status !== "running") {
        const started = await lanSyncStart(vaultId, vaultRoot);
        setSyncState(started);
      }
      const info = await lanSyncCreatePairing();
      setPairing(info);
      setMode("host-pair");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open pairing window.");
    } finally {
      setBusy(false);
    }
  };

  const handlePairSubmit = async (params: { addr: string; pin?: string; qrSecretHex?: string }) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setScannerOpen(false);
    try {
      const next = await lanSyncPair(params);
      prevPeerCountRef.current = next.peers.length;
      setSyncState(next);
      setNotice("Device paired and syncing.");
      resetToOverview(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pairing failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleQrDetected = (raw: string) => {
    const parsed = parseLanSyncQr(raw);
    if (!parsed) {
      setScannerOpen(false);
      setError(
        "That QR code is not a Threadboard v2 pairing code. Make sure both apps are updated.",
      );
      return;
    }
    if (syncState.vault_hash && parsed.v_h !== syncState.vault_hash) {
      setScannerOpen(false);
      setError("That QR code is for a different vault. Open the matching vault on both devices.");
      return;
    }
    if (syncState.device_id && parsed.id === syncState.device_id) {
      setScannerOpen(false);
      setError("Cannot pair a device with itself. Scan the code on your other device.");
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename device.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPin = async () => {
    if (!activePairing?.pin) return;
    try {
      await navigator.clipboard.writeText(activePairing.pin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 1600);
    } catch {
      // Ignore clipboard denials.
    }
  };

  const unpairedDiscovered = syncState.discovered.filter((d) => !d.already_paired);
  const canHostOrJoin = isNative && Boolean(vaultId && vaultRoot);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          resetToOverview(true);
          setNotice(null);
          setEditingName(false);
        }
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-md flex-col gap-0 overflow-hidden p-0 sm:max-h-[85dvh] sm:w-full sm:max-w-lg">
        <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <div className="flex min-w-0 flex-col gap-4">
            <DialogHeader className="pr-9 text-left">
              <DialogTitle className="leading-snug">Device sync</DialogTitle>
              <DialogDescription className="text-xs leading-relaxed sm:text-sm">
                Automatic encrypted sync across devices on the same Wi-Fi using native Rust delta
                transfers. Zero cloud servers.
              </DialogDescription>
            </DialogHeader>

            {!isNative ? (
              <div className="rounded-xl border border-border bg-surface/50 p-4 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">Desktop app required for LAN sync</p>
                <p className="mt-1.5">
                  Instant Wi-Fi discovery, automatic reconnect, and encrypted BLAKE3 delta sync run
                  natively in the Threadboard desktop and mobile apps. Open this vault in the app to
                  pair devices.
                </p>
              </div>
            ) : !vaultRoot ? (
              <div className="rounded-xl border border-border bg-surface/50 p-4 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">No local vault folder selected</p>
                <p className="mt-1.5">
                  Open a folder-backed vault on disk to enable device-to-device LAN sync.
                </p>
              </div>
            ) : (
              <>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-surface/40 px-3 py-2.5 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge variant={syncState.status === "running" ? "secondary" : "outline"}>
                      {syncState.status === "running" ? "LAN active" : "Starting…"}
                    </Badge>
                    {syncState.discovery_active ? (
                      <span className="text-[11px] text-muted-foreground">Auto-discovery on</span>
                    ) : syncState.status === "running" ? (
                      <span className="text-[11px] text-muted-foreground">
                        Pair via QR or address
                      </span>
                    ) : null}
                    {syncState.listen_addr && (
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {syncState.listen_addr}
                      </span>
                    )}
                  </div>
                  {syncState.last_sync_at && (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      Synced {new Date(syncState.last_sync_at).toLocaleTimeString()}
                    </span>
                  )}
                </div>

                {editingName ? (
                  <form
                    className="flex items-center gap-2"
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
                      className="h-9 flex-1 text-xs pointer-coarse:min-h-10"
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
                      <strong className="font-medium text-foreground">
                        {syncState.device_name}
                      </strong>{" "}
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
                    <PikaIcon
                      icon={AlertCircleIcon}
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 wrap-break-word">
                      {error ?? syncState.last_error}
                    </span>
                  </div>
                )}

                {notice && (
                  <output className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-3 text-xs text-foreground">
                    <PikaIcon
                      icon={CheckTickCircleIcon}
                      className="size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span>{notice}</span>
                  </output>
                )}

                {mode === "overview" && (
                  <div className="flex min-w-0 flex-col gap-4">
                    <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
                      <Button
                        type="button"
                        disabled={busy || !canHostOrJoin}
                        onClick={() => void handleStartHosting()}
                        className="h-9 w-full gap-1.5 sm:w-auto pointer-coarse:min-h-10"
                      >
                        <PikaIcon icon={QrIcon} className="size-4" aria-hidden="true" />
                        <span>Pair a new device</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || !canHostOrJoin}
                        onClick={() => {
                          setError(null);
                          setNotice(null);
                          setSelectedPeer(null);
                          setMode("join-pair");
                        }}
                        className="h-9 w-full sm:w-auto pointer-coarse:min-h-10"
                      >
                        Join with PIN or QR
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy || syncState.status !== "running"}
                        onClick={() => void handleSyncNow()}
                        className="h-9 w-full gap-1.5 sm:w-auto pointer-coarse:min-h-10"
                      >
                        <PikaIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
                        <span>Sync now</span>
                      </Button>
                    </div>

                    {unpairedDiscovered.length > 0 && (
                      <section className="min-w-0 space-y-2">
                        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                          Nearby on Wi-Fi ({unpairedDiscovered.length})
                        </h3>
                        <div className="flex flex-col gap-2">
                          {unpairedDiscovered.map((peer) => (
                            <div
                              key={peer.device_id}
                              className="flex flex-col gap-2 rounded-lg border border-border bg-surface/40 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="truncate font-medium text-foreground">
                                  {peer.device_name}
                                </div>
                                <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                  {peer.addr} · {peer.fingerprint.slice(0, 8)}
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-8 w-full shrink-0 sm:w-auto pointer-coarse:min-h-10"
                                onClick={() => {
                                  setError(null);
                                  setNotice(null);
                                  setSelectedPeer(peer);
                                  setManualAddr(peer.addr);
                                  setPinInput("");
                                  setMode("join-pair");
                                }}
                              >
                                Pair
                              </Button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    <section className="min-w-0 space-y-2">
                      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                        Paired devices ({syncState.peers.length})
                      </h3>
                      {syncState.peers.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-border/80 bg-surface/30 p-3 text-xs leading-relaxed text-muted-foreground">
                          No paired devices yet. Click <strong>Pair a new device</strong> on one
                          device and enter the 6-digit PIN or scan its QR code on the other. Once
                          paired, they reconnect automatically on the same Wi-Fi.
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
                                  <div className="text-[11px] text-muted-foreground">
                                    {peer.last_error}
                                  </div>
                                )}
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                aria-label={`Remove ${peer.device_name}`}
                                onClick={() =>
                                  void handleRemovePeer(peer.device_id, peer.device_name)
                                }
                                className="h-8 w-full shrink-0 gap-1.5 text-muted-foreground hover:text-destructive sm:w-auto pointer-coarse:min-h-10"
                              >
                                <PikaIcon
                                  icon={DeleteDustbin01Icon}
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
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
                      Zstd-compressed BLAKE3 delta transfers. Every overwritten file is snapshotted
                      first by version history.
                    </p>
                  </div>
                )}

                {mode === "host-pair" && (
                  <div className="flex min-w-0 flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <span className="text-sm font-medium">Pair a new device</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => resetToOverview(true)}
                        className="h-8 px-3 pointer-coarse:min-h-10"
                      >
                        Cancel
                      </Button>
                    </div>

                    {activePairing && remainingSec > 0 ? (
                      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface/50 p-4">
                        <p className="max-w-xs text-center text-xs leading-relaxed text-muted-foreground">
                          Scan this QR code or enter the 6-digit PIN on your other device. Pairing
                          finishes automatically.
                        </p>

                        {activePairing.addr.startsWith("127.") && (
                          <p
                            role="status"
                            className="w-full rounded-lg border border-border bg-muted/60 px-3 py-2 text-center text-[11px] leading-relaxed text-muted-foreground"
                          >
                            No LAN IP detected ({activePairing.addr}). Connect both devices to the
                            same Wi-Fi or local network, then generate a new code.
                          </p>
                        )}

                        {qrUrl ? (
                          <div className="w-full max-w-[min(14rem,62vw)] rounded-xl border border-border/60 bg-white p-2.5 shadow-xs">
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
                          <div className="aspect-square w-full max-w-[min(14rem,62vw)] animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
                        )}

                        <div className="flex flex-col items-center gap-1">
                          <div className="font-mono text-2xl font-semibold tracking-[0.22em] text-foreground select-all tabular-nums">
                            {formatPairingPin(activePairing.pin)}
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                            <span>{activePairing.addr}</span>
                            <span>·</span>
                            <span>Expires in {formatCountdown(remainingSec)}</span>
                            {activePairing.attempts_left < 5 && (
                              <>
                                <span>·</span>
                                <span>{activePairing.attempts_left} tries left</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleCopyPin()}
                            className="h-8 pointer-coarse:min-h-10"
                          >
                            {copiedPin ? "Copied PIN" : "Copy PIN"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleStartHosting()}
                            className="h-8 pointer-coarse:min-h-10"
                          >
                            New code
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface/40 p-5 text-center text-xs text-muted-foreground">
                        <p>Pairing window expired or closed.</p>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleStartHosting()}
                          className="h-9 pointer-coarse:min-h-10"
                        >
                          Generate new code
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {mode === "join-pair" && (
                  <div className="flex min-w-0 flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <span className="min-w-0 truncate text-sm font-medium">
                        {selectedPeer
                          ? `Pair with ${selectedPeer.device_name}`
                          : "Join another device"}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => resetToOverview(false)}
                        className="h-8 shrink-0 px-3 pointer-coarse:min-h-10"
                      >
                        Back
                      </Button>
                    </div>

                    {scannerOpen ? (
                      <QrCodeScanner
                        label="Scan pairing QR code"
                        expectedPrefix="TB2:"
                        onDetected={handleQrDetected}
                        onCancel={() => setScannerOpen(false)}
                      />
                    ) : (
                      <form
                        className="flex flex-col gap-3 rounded-xl border border-border bg-surface/40 p-4"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const addr = manualAddr.trim();
                          const pin = pinInput.replace(/\D/g, "");
                          if (!addr || pin.length !== 6) return;
                          void handlePairSubmit({ addr, pin });
                        }}
                      >
                        <div className="space-y-1.5">
                          <label
                            htmlFor="lan-sync-addr"
                            className="text-xs font-medium text-foreground"
                          >
                            Host address
                          </label>
                          <Input
                            id="lan-sync-addr"
                            value={manualAddr}
                            onChange={(e) => setManualAddr(e.target.value)}
                            placeholder="192.168.1.42:51234"
                            autoComplete="off"
                            spellCheck={false}
                            className="h-9 font-mono text-xs pointer-coarse:min-h-10"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="lan-sync-pin"
                            className="text-xs font-medium text-foreground"
                          >
                            6-digit pairing PIN
                          </label>
                          <Input
                            id="lan-sync-pin"
                            value={pinInput}
                            onChange={(e) =>
                              setPinInput(e.target.value.replace(/[^\d\s]/g, "").slice(0, 7))
                            }
                            inputMode="numeric"
                            placeholder="482 917"
                            autoComplete="off"
                            className="h-10 text-center font-mono text-lg tracking-[0.2em] tabular-nums pointer-coarse:min-h-11"
                          />
                        </div>

                        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                          <Button
                            type="submit"
                            disabled={
                              busy || !manualAddr.trim() || pinInput.replace(/\D/g, "").length !== 6
                            }
                            className="h-9 flex-1 pointer-coarse:min-h-10"
                          >
                            {busy ? "Pairing…" : "Connect & sync"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              setError(null);
                              setScannerOpen(true);
                            }}
                            className="h-9 gap-1.5 pointer-coarse:min-h-10"
                          >
                            <PikaIcon icon={QrIcon} className="size-4" aria-hidden="true" />
                            <span>Scan QR</span>
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
