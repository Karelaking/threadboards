"use client";

import * as React from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getVisiblePageTitle } from "@/lib/modus-routes";
import type { VaultFileRecord } from "@/lib/modus-vault";

export interface WorkspaceDialogsProps {
  newFolderModal: { open: boolean; name: string };
  renameModal: { file: VaultFileRecord | null; targetPath: string };
  deleteTarget: VaultFileRecord | null;
  deleteFolderTarget: string | null;
  deleteFolderStats: { notes: number; subfolders: number } | null;
  onNewFolderChange: (next: { open: boolean; name: string }) => void;
  onNewFolderSubmit: (e: React.FormEvent) => void;
  onRenameChange: (next: { file: VaultFileRecord | null; targetPath: string }) => void;
  onRenameSubmit: (e: React.FormEvent) => void;
  onCancelDeleteNote: () => void;
  onConfirmDeleteNote: () => void;
  onCancelDeleteFolder: () => void;
  onConfirmDeleteFolder: () => void;
}

/** Collection of vault management modals (new folder, rename/move, delete confirmations). */
export const WorkspaceDialogs = React.memo(function WorkspaceDialogs({
  newFolderModal,
  renameModal,
  deleteTarget,
  deleteFolderTarget,
  deleteFolderStats,
  onNewFolderChange,
  onNewFolderSubmit,
  onRenameChange,
  onRenameSubmit,
  onCancelDeleteNote,
  onConfirmDeleteNote,
  onCancelDeleteFolder,
  onConfirmDeleteFolder,
}: WorkspaceDialogsProps) {
  const newFolderInputRef = React.useRef<HTMLInputElement | null>(null);
  const renamePathInputRef = React.useRef<HTMLInputElement | null>(null);
  const deleteNoteCancelRef = React.useRef<HTMLButtonElement | null>(null);
  const deleteFolderCancelRef = React.useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <Dialog
        open={newFolderModal.open}
        onOpenChange={(open) => onNewFolderChange({ ...newFolderModal, open })}
      >
        <DialogContent initialFocus={newFolderInputRef} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">New Vault Folder</DialogTitle>
            <DialogDescription className="text-xs">
              Organize Markdown pages into local subdirectories.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onNewFolderSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-folder-name" className="text-xs">
                Folder Path
              </Label>
              <Input
                ref={newFolderInputRef}
                id="new-folder-name"
                name="folderPath"
                minLength={1}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="done"
                placeholder="Research/Drafts"
                value={newFolderModal.name}
                onChange={(e) => onNewFolderChange({ ...newFolderModal, name: e.target.value })}
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onNewFolderChange({ open: false, name: "" })}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="rounded-full bg-brand-purple text-brand-purple-foreground"
              >
                Create Folder
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={renameModal.file !== null}
        onOpenChange={(open) => {
          if (!open) onRenameChange({ file: null, targetPath: "" });
        }}
      >
        <DialogContent initialFocus={renamePathInputRef} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading">Rename or Move File</DialogTitle>
            <DialogDescription className="text-xs">
              Update page name or subfolder path inside the local vault.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onRenameSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rename-path-input" className="text-xs">
                Target Path (.md)
              </Label>
              <Input
                ref={renamePathInputRef}
                id="rename-path-input"
                name="targetPath"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="done"
                value={renameModal.targetPath}
                onChange={(e) => onRenameChange({ ...renameModal, targetPath: e.target.value })}
                className="font-mono text-xs"
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onRenameChange({ file: null, targetPath: "" })}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="rounded-full bg-brand-purple text-brand-purple-foreground"
              >
                Save Path
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) onCancelDeleteNote();
        }}
      >
        <AlertDialogContent initialFocus={deleteNoteCancelRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete &ldquo;{deleteTarget ? getVisiblePageTitle(deleteTarget.title) : "New page"}
              &rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes this page from your local drive (bypassing OS Trash/Recycle
              Bin). This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={deleteNoteCancelRef}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onConfirmDeleteNote}>
              Delete Page
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleteFolderTarget !== null}
        onOpenChange={(open) => {
          if (!open) onCancelDeleteFolder();
        }}
      >
        <AlertDialogContent initialFocus={deleteFolderCancelRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete folder &ldquo;{deleteFolderTarget}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteFolderStats &&
              (deleteFolderStats.notes > 0 || deleteFolderStats.subfolders > 0)
                ? `This will permanently delete ${deleteFolderStats.notes} ${
                    deleteFolderStats.notes === 1 ? "page" : "pages"
                  }${
                    deleteFolderStats.subfolders > 0
                      ? ` and ${deleteFolderStats.subfolders} ${
                          deleteFolderStats.subfolders === 1 ? "subfolder" : "subfolders"
                        }`
                      : ""
                  } from your local drive, bypassing OS Trash/Recycle Bin.`
                : "This empty folder will be removed from your local drive."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={deleteFolderCancelRef}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onConfirmDeleteFolder}>
              Delete Folder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
});
