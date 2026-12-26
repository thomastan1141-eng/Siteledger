"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Box,
  ExternalLink,
  FolderPlus,
  ImagePlus,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  createProject3dFolder,
  deleteProject3dFolder,
  ensureProject3dFolders,
  moveProject3dImage,
  removeProject3dImage,
  renameProject3dFolder,
  saveTour3dLink,
  selectOverview3dImage,
  setProject3dImagePublished,
  uploadProject3dImages,
} from "@/lib/services/projects";
import {
  DEFAULT_3D_FOLDER_ID,
  folderImageCounts,
  imagesInFolder,
  is3dImagePublished,
  normalizeProject3dState,
} from "@/lib/project-3d";
import type { Project } from "@/lib/types";
import { isImageFile } from "@/lib/utils";
import {
  SiteButton,
  SiteField,
  SiteInput,
  SiteSection,
} from "./primitives";

export { getOverviewDisplayImage } from "@/lib/project-3d";

export function Overview3DPanel({
  project,
  editable = false,
  clientView = false,
  onUpdated,
}: {
  project: Project;
  editable?: boolean;
  clientView?: boolean;
  onUpdated?: (next: Project) => void;
}) {
  const normalized = useMemo(
    () => normalizeProject3dState(project),
    [project],
  );
  const folders = useMemo(() => {
    if (!clientView) return normalized.folders3d || [];
    return (normalized.folders3d || []).filter((folder) =>
      (normalized.images3d || []).some(
        (img) =>
          is3dImagePublished(img) &&
          (img.folderId || DEFAULT_3D_FOLDER_ID) === folder.id,
      ),
    );
  }, [clientView, normalized]);

  const [link, setLink] = useState(project.tour3dUrl || "");
  const [label, setLabel] = useState(project.tour3dLabel || "");
  const [editingLink, setEditingLink] = useState(!project.tour3dUrl);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [selectedFolderId, setSelectedFolderId] = useState(
    folders[0]?.id || DEFAULT_3D_FOLDER_ID,
  );
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const workspaceId = project.workspaceId || project.companyId;
  const counts = folderImageCounts(
    normalized.folders3d || [],
    normalized.images3d || [],
  );

  const visibleImages = useMemo(() => {
    const inFolder = imagesInFolder(
      normalized.images3d || [],
      selectedFolderId,
    );
    return clientView ? inFolder.filter(is3dImagePublished) : inFolder;
  }, [clientView, normalized.images3d, selectedFolderId]);

  const selectedOverviewId = project.overview3dImageId;

  useEffect(() => {
    setLink(project.tour3dUrl || "");
    setLabel(project.tour3dLabel || "");
    if (project.tour3dUrl) setEditingLink(false);
  }, [project.tour3dUrl, project.tour3dLabel]);

  useEffect(() => {
    if (folders.some((f) => f.id === selectedFolderId)) return;
    setSelectedFolderId(folders[0]?.id || DEFAULT_3D_FOLDER_ID);
  }, [folders, selectedFolderId]);

  useEffect(() => {
    if (!editable || clientView) return;
    ensureProject3dFolders(project.id, workspaceId)
      .then((next) => {
        if (
          next.folders3d?.length !== project.folders3d?.length ||
          next.images3d?.length !== project.images3d?.length
        ) {
          onUpdated?.(next);
        }
      })
      .catch(() => {
        /* non-blocking */
      });
  }, [
    editable,
    clientView,
    project.id,
    project.folders3d?.length,
    project.images3d?.length,
    workspaceId,
    onUpdated,
  ]);

  async function onSaveLink(e: FormEvent) {
    e.preventDefault();
    if (!link.trim()) {
      setError("Enter a 3D link first.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = await saveTour3dLink(project.id, link, label, workspaceId);
      onUpdated?.(next);
      setEditingLink(false);
      setMessage("3D link saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save link");
    } finally {
      setBusy(false);
    }
  }

  async function onUpload(files: FileList | File[] | null) {
    if (!files || !editable) return;
    const imagesOnly = Array.from(files).filter((f) => isImageFile(f));
    if (!imagesOnly.length) {
      setError("Please choose image files for 3D / panorama upload.");
      return;
    }

    setUploading(true);
    setError("");
    setMessage("");
    try {
      const next = await uploadProject3dImages(
        project.id,
        imagesOnly,
        selectedFolderId,
        (fileName, pct) =>
          setProgress((prev) => ({ ...prev, [fileName]: pct })),
        workspaceId,
      );
      onUpdated?.(next);
      setMessage(`${imagesOnly.length} image(s) uploaded to this folder.`);
      setProgress({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function onSelectOverview(imageId: string) {
    setError("");
    try {
      const next = await selectOverview3dImage(
        project.id,
        imageId,
        workspaceId,
      );
      onUpdated?.(next);
      setMessage("Overview image updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to select image");
    }
  }

  async function onTogglePublish(imageId: string, publish: boolean) {
    setError("");
    try {
      const next = await setProject3dImagePublished(
        project.id,
        imageId,
        publish,
        workspaceId,
      );
      onUpdated?.(next);
      setMessage(publish ? "Image published for clients." : "Image is private.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    }
  }

  async function onCreateFolder(e: FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setError("");
    try {
      const next = await createProject3dFolder(
        project.id,
        newFolderName,
        workspaceId,
      );
      onUpdated?.(next);
      setNewFolderName("");
      setSelectedFolderId(next.folders3d?.[next.folders3d.length - 1]?.id || "");
      setMessage("Folder created.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create folder");
    }
  }

  return (
    <SiteSection
      title="3D view"
      description={
        clientView
          ? "Published 3D stills grouped by version folder."
          : "Save a tour link, organize stills in folders, publish individually, and set the overview hero."
      }
    >
      <div className="site-3d-panel">
        <div className="site-3d-link-card">
          <div className="site-3d-link-head">
            <Box size={18} />
            <div>
              <strong>3D tour link</strong>
              <p>Matterport, Kuula, or any shareable 3D walkthrough URL.</p>
            </div>
          </div>

          {editable && editingLink ? (
            <form onSubmit={onSaveLink} className="site-3d-link-form">
              <SiteField label="3D link URL">
                <SiteInput
                  type="url"
                  placeholder="https://my.matterport.com/show/?m=..."
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  required
                />
              </SiteField>
              <SiteField label="Label (optional)">
                <SiteInput
                  placeholder="Living room 3D tour"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </SiteField>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <SiteButton type="submit" variant="accent" disabled={busy}>
                  {busy ? "Saving…" : "Save 3D link"}
                </SiteButton>
                {project.tour3dUrl ? (
                  <SiteButton
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setLink(project.tour3dUrl || "");
                      setLabel(project.tour3dLabel || "");
                      setEditingLink(false);
                    }}
                  >
                    Cancel
                  </SiteButton>
                ) : null}
              </div>
            </form>
          ) : project.tour3dUrl ? (
            <div className="site-3d-saved-link">
              <a
                href={project.tour3dUrl}
                target="_blank"
                rel="noreferrer"
                className="site-3d-open-link"
              >
                <span>{project.tour3dLabel || project.tour3dUrl}</span>
                <ExternalLink size={16} />
              </a>
              {editable ? (
                <button
                  type="button"
                  className="site-3d-edit-link"
                  onClick={() => setEditingLink(true)}
                >
                  <Pencil size={14} />
                  Edit link
                </button>
              ) : null}
            </div>
          ) : (
            <p className="site-3d-empty">No 3D tour link yet.</p>
          )}
        </div>

        <div className="site-3d-images-card">
          <div className="site-3d-link-head">
            <ImagePlus size={18} />
            <div>
              <strong>3D images</strong>
              <p>
                {editable
                  ? "Choose a folder, upload stills, publish per image, and set overview separately."
                  : clientView
                    ? "Published images in each folder."
                    : "Images in the selected folder."}
              </p>
            </div>
          </div>

          <div className="site-3d-folder-layout">
            <div className="site-3d-folder-rail">
              {folders.map((folder) => {
                const count = clientView
                  ? (normalized.images3d || []).filter(
                      (img) =>
                        is3dImagePublished(img) &&
                        (img.folderId || DEFAULT_3D_FOLDER_ID) === folder.id,
                    ).length
                  : counts[folder.id] || 0;
                if (clientView && count === 0) return null;
                const active = folder.id === selectedFolderId;
                return (
                  <FolderRow
                    key={folder.id}
                    folder={folder}
                    active={active}
                    count={count}
                    editable={editable && !clientView}
                    renaming={renamingFolderId === folder.id}
                    renameValue={renameValue}
                    onSelect={() => setSelectedFolderId(folder.id)}
                    onRenameStart={() => {
                      setRenamingFolderId(folder.id);
                      setRenameValue(folder.name);
                    }}
                    onRenameChange={setRenameValue}
                    onRenameSave={async () => {
                      try {
                        const next = await renameProject3dFolder(
                          project.id,
                          folder.id,
                          renameValue,
                          workspaceId,
                        );
                        onUpdated?.(next);
                        setRenamingFolderId(null);
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : "Rename failed",
                        );
                      }
                    }}
                    onRenameCancel={() => setRenamingFolderId(null)}
                    onDelete={async () => {
                      try {
                        const next = await deleteProject3dFolder(
                          project.id,
                          folder.id,
                          workspaceId,
                        );
                        onUpdated?.(next);
                        if (selectedFolderId === folder.id) {
                          setSelectedFolderId(
                            next.folders3d?.[0]?.id || DEFAULT_3D_FOLDER_ID,
                          );
                        }
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : "Delete failed",
                        );
                      }
                    }}
                    canDelete={(normalized.folders3d || []).length > 1}
                  />
                );
              })}

              {editable && !clientView ? (
                <form onSubmit={onCreateFolder} className="site-3d-new-folder">
                  <SiteInput
                    placeholder="New folder name"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                  />
                  <SiteButton type="submit" variant="ghost" title="Add folder">
                    <FolderPlus size={16} />
                  </SiteButton>
                </form>
              ) : null}
            </div>

            <div className="site-3d-folder-content">
              {editable && !clientView ? (
                <label
                  className="site-dropzone"
                  data-active={dragOver}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    onUpload(e.dataTransfer.files);
                  }}
                >
                  <strong>
                    {uploading ? "Uploading…" : "Drop images into this folder"}
                  </strong>
                  <span>JPG / PNG / HEIC · multiple files · new uploads start as Private</span>
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.heic,.heif,image/*"
                    multiple
                    disabled={uploading}
                    onChange={(e) => {
                      onUpload(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              ) : null}

              {visibleImages.length ? (
                <div className="site-3d-grid">
                  {visibleImages.map((image) => {
                    const isOverview = image.id === selectedOverviewId;
                    const published = is3dImagePublished(image);
                    return (
                      <ImageTile
                        key={image.id}
                        image={image}
                        editable={editable && !clientView}
                        isOverview={isOverview}
                        published={published}
                        folders={normalized.folders3d || []}
                        currentFolderId={image.folderId || DEFAULT_3D_FOLDER_ID}
                        onSetOverview={() => onSelectOverview(image.id)}
                        onTogglePublish={(pub) =>
                          onTogglePublish(image.id, pub)
                        }
                        onMove={async (folderId) => {
                          try {
                            const next = await moveProject3dImage(
                              project.id,
                              image.id,
                              folderId,
                              workspaceId,
                            );
                            onUpdated?.(next);
                          } catch (err) {
                            setError(
                              err instanceof Error ? err.message : "Move failed",
                            );
                          }
                        }}
                        onRemove={async () => {
                          try {
                            const next = await removeProject3dImage(
                              project.id,
                              image.id,
                              workspaceId,
                            );
                            onUpdated?.(next);
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Failed to remove image",
                            );
                          }
                        }}
                        progress={progress[image.fileName]}
                      />
                    );
                  })}
                </div>
              ) : (
                <p className="site-3d-empty">
                  {clientView
                    ? "No published images in this folder."
                    : "No images in this folder yet."}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {message ? (
        <p style={{ marginTop: 12, color: "var(--site-success)", fontSize: 13 }}>
          {message}
        </p>
      ) : null}
      {error ? (
        <p style={{ marginTop: 12, color: "var(--site-danger)", fontSize: 13 }}>
          {error}
        </p>
      ) : null}
    </SiteSection>
  );
}

function FolderRow(props: {
  folder: { id: string; name: string };
  active: boolean;
  count: number;
  editable: boolean;
  renaming: boolean;
  renameValue: string;
  onSelect: () => void;
  onRenameStart: () => void;
  onRenameChange: (v: string) => void;
  onRenameSave: () => void;
  onRenameCancel: () => void;
  onDelete: () => void;
  canDelete: boolean;
}) {
  const {
    folder,
    active,
    count,
    editable,
    renaming,
    renameValue,
    onSelect,
    onRenameStart,
    onRenameChange,
    onRenameSave,
    onRenameCancel,
    onDelete,
    canDelete,
  } = props;

  return (
    <div className="site-3d-folder-row" data-active={active}>
      {renaming ? (
        <FolderRenameInline
          value={renameValue}
          onChange={onRenameChange}
          onSave={onRenameSave}
          onCancel={onRenameCancel}
        />
      ) : (
        <>
          <button type="button" className="site-3d-folder-btn" onClick={onSelect}>
            <span>{folder.name}</span>
            <span className="site-3d-folder-count">{count}</span>
          </button>
          {editable ? (
            <span className="site-3d-folder-actions">
              <button type="button" onClick={onRenameStart} aria-label="Rename folder">
                <Pencil size={13} />
              </button>
              {canDelete ? (
                <button type="button" onClick={onDelete} aria-label="Delete folder">
                  <Trash2 size={13} />
                </button>
              ) : null}
            </span>
          ) : null}
        </>
      )}
    </div>
  );
}

function FolderRenameInline({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="site-3d-folder-rename">
      <SiteInput value={value} onChange={(e) => onChange(e.target.value)} />
      <SiteButton type="button" variant="accent" onClick={onSave}>
        Save
      </SiteButton>
      <SiteButton type="button" variant="ghost" onClick={onCancel}>
        Cancel
      </SiteButton>
    </div>
  );
}

function ImageTile({
  image,
  editable,
  isOverview,
  published,
  folders,
  currentFolderId,
  onSetOverview,
  onTogglePublish,
  onMove,
  onRemove,
  progress,
}: {
  image: {
    id: string;
    fileName: string;
    downloadUrl: string;
    folderId?: string;
  };
  editable: boolean;
  isOverview: boolean;
  published: boolean;
  folders: { id: string; name: string }[];
  currentFolderId: string;
  onSetOverview: () => void;
  onTogglePublish: (publish: boolean) => void;
  onMove: (folderId: string) => void;
  onRemove: () => void;
  progress?: number;
}) {
  return (
    <div className="site-3d-tile-wrap">
      <div className="site-3d-tile" data-selected={isOverview}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image.downloadUrl} alt={image.fileName} />
        {isOverview ? (
          <span className="site-3d-selected-badge">Overview</span>
        ) : null}
        {progress != null ? (
          <div className="site-upload-preview-progress">
            <i style={{ width: `${progress}%` }} />
          </div>
        ) : null}
      </div>
      <PubStatusBadges published={published} isOverview={isOverview} />
      {editable ? (
        <ImageTileToolbar
          folders={folders}
          currentFolderId={currentFolderId}
          published={published}
          onSetOverview={onSetOverview}
          onTogglePublish={onTogglePublish}
          onMove={onMove}
          onRemove={onRemove}
        />
      ) : null}
    </div>
  );
}

function PubStatusBadges({
  published,
  isOverview,
}: {
  published: boolean;
  isOverview: boolean;
}) {
  return (
    <div className="site-3d-status-badges">
      <span
        className="site-3d-pub-badge"
        data-published={published ? "true" : "false"}
      >
        {published ? "Published" : "Private"}
      </span>
      {isOverview ? (
        <span className="site-3d-pub-badge" data-overview="true">
          Hero
        </span>
      ) : null}
    </div>
  );
}

function ImageTileToolbar({
  folders,
  currentFolderId,
  published,
  onSetOverview,
  onTogglePublish,
  onMove,
  onRemove,
}: {
  folders: { id: string; name: string }[];
  currentFolderId: string;
  published: boolean;
  onSetOverview: () => void;
  onTogglePublish: (publish: boolean) => void;
  onMove: (folderId: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="site-3d-tile-actions">
      <SiteButton type="button" variant="ghost" onClick={onSetOverview}>
        Set as overview
      </SiteButton>
      <SiteButton
        type="button"
        variant={published ? "ghost" : "accent"}
        onClick={() => onTogglePublish(!published)}
      >
        {published ? "Unpublish" : "Publish"}
      </SiteButton>
      <label className="site-3d-move-select">
        <span className="sr-only">Move to folder</span>
        <select
          value={currentFolderId}
          onChange={(e) => {
            if (e.target.value !== currentFolderId) onMove(e.target.value);
          }}
        >
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              Move to {f.name}
            </option>
          ))}
        </select>
      </label>
      <SiteButton type="button" variant="ghost" onClick={onRemove}>
        <Trash2 size={14} />
      </SiteButton>
    </div>
  );
}