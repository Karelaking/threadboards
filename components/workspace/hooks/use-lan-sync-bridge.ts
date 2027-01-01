"use client";

import * as React from "react";

import { deleteVaultNote, saveVaultFile, type VaultFileRecord } from "@/lib/modus-vault";
import {
  listenVaultChanged,
  vaultDeleteEntryNative,
  vaultReadFileNative,
  vaultWriteFileNative,
} from "@/lib/vault-fs-native";
import {
  isLanSyncNativeAvailable,
  lanSyncDefaultRoot,
  lanSyncNow,
  lanSyncSetDraftPending,
  lanSyncStart,
  lanSyncStop,
  listenLanSyncState,
} from "@/lib/vault-lan-sync-native";

interface UseLanSyncBridgeOptions {
  vaultId: string | null;
  directVaultRoot: string | null;
  isReady: boolean;
  files: VaultFileRecord[];
}

export interface UseLanSyncBridgeResult {
  p2pConnectedCount: number;
  activeVaultRootForP2p: string | null;
  mirrorVaultRootForP2p: string | null;
  reportDraftPending: (pending: boolean) => void;
  notifyFileSaved: (relPath: string, content: string) => void;
  notifyFileDeleted: (relPath: string) => void;
}

/**
 * Manages the native Rust LAN device sync lifecycle, automatic mirror-folder sync for
 * non-direct vaults (browser handles & Android SAF tree URIs), and event-driven draft status
 * updates (replacing continuous IPC polling).
 */
export function useLanSyncBridge({
  vaultId,
  directVaultRoot,
  isReady,
  files,
}: UseLanSyncBridgeOptions): UseLanSyncBridgeResult {
  const [p2pConnectedCount, setP2pConnectedCount] = React.useState(0);
  const [mirrorState, setMirrorState] = React.useState<{ vaultId: string; path: string } | null>(
    null,
  );
  const mirrorEchoPathsRef = React.useRef<Set<string>>(new Set());
  const seededMirrorVaultRef = React.useRef<string | null>(null);
  const lastDraftPendingRef = React.useRef<boolean>(false);

  const mirrorVaultRootForP2p =
    !directVaultRoot && vaultId && mirrorState?.vaultId === vaultId ? mirrorState.path : null;
  const activeVaultRootForP2p = directVaultRoot ?? mirrorVaultRootForP2p;

  const reportDraftPending = React.useCallback((pending: boolean) => {
    if (!isLanSyncNativeAvailable()) return;
    if (lastDraftPendingRef.current === pending) return;
    lastDraftPendingRef.current = pending;
    void lanSyncSetDraftPending(pending).catch(() => {});
  }, []);

  const notifyFileSaved = React.useCallback(
    (relPath: string, content: string) => {
      if (!isLanSyncNativeAvailable()) return;
      if (mirrorVaultRootForP2p) {
        mirrorEchoPathsRef.current.add(relPath);
        void vaultWriteFileNative(mirrorVaultRootForP2p, relPath, content, {
          snapshot_before_overwrite: false,
          encrypt_history: false,
        })
          .then(() => lanSyncNow())
          .catch(() => {});
      } else {
        void lanSyncNow().catch(() => {});
      }
    },
    [mirrorVaultRootForP2p],
  );

  const notifyFileDeleted = React.useCallback(
    (relPath: string) => {
      if (!isLanSyncNativeAvailable()) return;
      if (mirrorVaultRootForP2p) {
        mirrorEchoPathsRef.current.add(relPath);
        void vaultDeleteEntryNative(mirrorVaultRootForP2p, relPath, false)
          .then(() => lanSyncNow())
          .catch(() => {});
      } else {
        void lanSyncNow().catch(() => {});
      }
    },
    [mirrorVaultRootForP2p],
  );

  React.useEffect(() => {
    if (!isLanSyncNativeAvailable() || !vaultId || directVaultRoot) return;
    let mounted = true;
    void lanSyncDefaultRoot(vaultId)
      .then((dir) => {
        if (mounted) setMirrorState({ vaultId, path: dir });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [vaultId, directVaultRoot]);

  // Seed mirror folder once so peers receive existing notes for browser-handle & SAF vaults.
  React.useEffect(() => {
    if (
      !isLanSyncNativeAvailable() ||
      directVaultRoot ||
      !mirrorVaultRootForP2p ||
      !vaultId ||
      !isReady
    ) {
      return;
    }
    const seedKey = `${vaultId}::${mirrorVaultRootForP2p}`;
    if (seededMirrorVaultRef.current === seedKey) return;
    seededMirrorVaultRef.current = seedKey;
    void (async () => {
      for (const file of files) {
        try {
          await vaultWriteFileNative(mirrorVaultRootForP2p, file.path, file.content, {
            snapshot_before_overwrite: false,
            encrypt_history: false,
          });
        } catch {
          // Non-fatal: continue mirroring remaining notes.
        }
      }
      void lanSyncNow().catch(() => {});
    })();
  }, [directVaultRoot, files, isReady, mirrorVaultRootForP2p, vaultId]);

  // Pull incoming LAN sync changes from the mirror folder back into the open vault.
  React.useEffect(() => {
    if (!isLanSyncNativeAvailable() || directVaultRoot || !mirrorVaultRootForP2p) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listenVaultChanged((batch) => {
      if (!active || batch.root !== mirrorVaultRootForP2p) return;
      void (async () => {
        for (const rel of batch.updated) {
          if (mirrorEchoPathsRef.current.has(rel)) {
            mirrorEchoPathsRef.current.delete(rel);
            continue;
          }
          try {
            const read = await vaultReadFileNative(mirrorVaultRootForP2p, rel);
            await saveVaultFile(rel, read.content);
          } catch {
            // Skip unreadable remote updates.
          }
        }
        for (const rel of batch.removed) {
          if (mirrorEchoPathsRef.current.has(rel)) {
            mirrorEchoPathsRef.current.delete(rel);
            continue;
          }
          try {
            await deleteVaultNote(rel);
          } catch {
            // Already removed.
          }
        }
      })();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [directVaultRoot, mirrorVaultRootForP2p]);

  React.useEffect(() => {
    if (!isLanSyncNativeAvailable()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listenLanSyncState((next) => {
      if (!active) return;
      setP2pConnectedCount(
        next.peers.filter((peer) => peer.state === "connected" || peer.state === "syncing").length,
      );
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      active = false;
      unlisten?.();
      lastDraftPendingRef.current = false;
      void lanSyncSetDraftPending(false).catch(() => {});
      void lanSyncStop().catch(() => {});
    };
  }, []);

  React.useEffect(() => {
    if (!isLanSyncNativeAvailable()) return;
    if (!vaultId || !activeVaultRootForP2p) {
      void lanSyncStop().catch(() => {});
      return;
    }
    void lanSyncStart(vaultId, activeVaultRootForP2p).catch(() => {});
  }, [activeVaultRootForP2p, vaultId]);

  return {
    p2pConnectedCount,
    activeVaultRootForP2p,
    mirrorVaultRootForP2p,
    reportDraftPending,
    notifyFileSaved,
    notifyFileDeleted,
  };
}
