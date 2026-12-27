"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  ImagePlus,
  Pencil,
  Star,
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
import type { Project, Project3DImage, Project3DFolder } from "@/lib/types";
import { isImageFile } from "@/lib/utils";
import {
  Overview3DLightbox,
  downloadProject3dImage,
} from "@/components/progress/overview-3d-lightbox";
import {
  InlineSaveFeedback,
  useInlineSaveFeedback,
} from "@/components/ui/inline-save-feedback";
import {
  SiteButton,
  SiteField,
  SiteInput,
  SiteSection,
} from "./primitives";
import { useAuth } from "@/lib/auth-context";
import {
  patchFiles3dFromProject,
  peekFiles3dSession,
  setFiles3dFolder,
  setFiles3dSession,
} from "@/lib/cache/files-3d-session";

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
  const { profile } = useAuth();
  const uid = profile?.uid ?? "";
  const normalized = useMemo(
    () => normalizeProject3dState(project),
    [project],
  );

  const hostFolders = normalized.folders3d || [];
  const clientFolders = useMemo(
    () =>
      hostFolders.filter((folder) =>
        (normalized.images3d || []).some(
          (img) =>
            is3dImagePublished(img) &&
            (img.folderId || DEFAULT_3D_FOLDER_ID) === folder.id,
        ),
      ),
    [hostFolders, normalized.images3d],
  );
  const folders = clientView ? clientFolders : hostFolders;

  const [link, setLink] = useState(project.tour3dUrl || "");
  const [label, setLabel] = useState(project.tour3dLabel || "");
  const [editingLink, setEditingLink] = useState(!project.tour3dUrl);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const linkSaveFeedback = useInlineSaveFeedback();
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [selectedFolderId, setSelectedFolderId] = useState(
    folders[0]?.id || DEFAULT_3D_FOLDER_ID,
  );
  const [expandedClientFolders, setExpandedClientFolders] = useState<
    Record<string, boolean>
  >({});
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [moveMenuImageId, setMoveMenuImageId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    images: Project3DImage[];
    index: number;
  } | null>(null);

  const workspaceId = project.workspaceId || project.companyId;
  const counts = folderImageCounts(hostFolders, normalized.images3d || []);
  const selectedOverviewId = project.overview3dImageId;

  const hostVisibleImages = useMemo(
    () => imagesInFolder(normalized.images3d || [], selectedFolderId),
    [normalized.images3d, selectedFolderId],
  );

  useEffect(() => {
    setLink(project.tour3dUrl || "");
    setLabel(project.tour3dLabel || "");
    if (project.tour3dUrl) setEditingLink(false);
  }, [project.tour3dUrl, project.tour3dLabel]);

  useEffect(() => {
    if (!uid) return;
    const hit = peekFiles3dSession(uid, project.id, clientView);
    if (hit?.fresh && hit.entry.currentFolderId) {
      const id = hit.entry.currentFolderId;
      if (folders.some((f) => f.id === id)) {
        setSelectedFolderId(id);
        return;
      }
    }
    if (folders.some((f) => f.id === selectedFolderId)) return;
    setSelectedFolderId(folders[0]?.id || DEFAULT_3D_FOLDER_ID);
  }, [folders, selectedFolderId, uid, project.id, clientView]);

  useEffect(() => {
    if (!uid) return;
    setFiles3dSession(uid, project.id, clientView, project, selectedFolderId);
  }, [uid, project, clientView, selectedFolderId]);

  useEffect(() => {
    if (!uid) return;
    patchFiles3dFromProject(uid, project.id, clientView, project);
  }, [uid, project, clientView]);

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
      .catch(() => {});
  }, [
    editable,
    clientView,
    project.id,
    project.folders3d?.length,
    project.images3d?.length,
    workspaceId,
    onUpdated,
  ]);

  function openLightbox(images: Project3DImage[], imageId: string) {
    const idx = images.findIndex((i) => i.id === imageId);
    if (idx < 0) return;
    setLightbox({ images, index: idx });
  }

  async function onSaveLink(e: FormEvent) {
    e.preventDefault();
    if (!link.trim()) {
      setError("Enter a 3D link first.");
      return;
    }
    const trimmedLink = link.trim();
    const trimmedLabel = label.trim();
    if (
      trimmedLink === (project.tour3dUrl || "").trim() &&
      trimmedLabel === (project.tour3dLabel || "").trim()
    ) {
      linkSaveFeedback.reportNoChanges();
      return;
    }
    linkSaveFeedback.startSaving();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = await saveTour3dLink(
        project.id,
        trimmedLink,
        trimmedLabel,
        workspaceId,
      );
      onUpdated?.(next);
      linkSaveFeedback.reportSuccess();
      setEditingLink(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save link");
      linkSaveFeedback.reportError();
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
      setMessage(`${imagesOnly.length} image(s) uploaded.`);
      setProgress({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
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
      const created = next.folders3d?.[next.folders3d.length - 1]?.id;
      if (created) setSelectedFolderId(created);
      setMessage("Folder created.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create folder");
    }
  }

  function publishedCountInFolder(folderId: string) {
    return (normalized.images3d || []).filter(
      (img) =>
        is3dImagePublished(img) &&
        (img.folderId || DEFAULT_3D_FOLDER_ID) === folderId,
    ).length;
  }

  return (
    <SiteSection
      title="3D view"
      description={
        clientView
          ? "Published 3D stills by version folder."
          : "Tour link, version folders, per-image publish, and overview hero."
      }
    >
      <div className="site-3d-panel site-3d-panel--stacked">
        <div className="site-3d-link-card">
          <div className="site-3d-link-head">
            <Box size={18} />
            <div>
              <strong>3D tour link</strong>
              <p>Matterport, Kuula, or any shareable walkthrough URL.</p>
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
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                  alignItems: "flex-start",
                }}
              >
                <InlineSaveFeedback visual={linkSaveFeedback.visual}>
                  <SiteButton type="submit" variant="accent" disabled={busy}>
                    {busy ? "Saving…" : "Save 3D link"}
                  </SiteButton>
                </InlineSaveFeedback>
                {project.tour3dUrl ? (
                  <SiteButton
                    type="button"
                    variant="ghost"
                    onClick={() => setEditingLink(false)}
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

        <div className="site-3d-images-card site-3d-images-card--wide">
          <div className="site-3d-link-head">
            <ImagePlus size={18} />
            <div>
              <strong>3D images</strong>
              <p>
                {clientView
                  ? "Expand a folder to view published stills."
                  : editable
                    ? "Upload, publish, and set overview per image."
                    : "Published folders and stills."}
              </p>
            </div>
          </div>

          {clientView ? (
            <ClientFolderGallery
              folders={folders}
              normalized={normalized}
              overviewId={selectedOverviewId}
              expanded={expandedClientFolders}
              onToggleFolder={(id) =>
                setExpandedClientFolders((prev) => ({
                  ...prev,
                  [id]: !prev[id],
                }))
              }
              publishedCountInFolder={publishedCountInFolder}
              onOpenLightbox={openLightbox}
            />
          ) : (
            <>
              <HostFolderTabs
                folders={folders}
                selectedFolderId={selectedFolderId}
                counts={counts}
                editable={editable}
                renamingFolderId={renamingFolderId}
                renameValue={renameValue}
                newFolderName={newFolderName}
                onSelectFolder={setSelectedFolderId}
                onRenameStart={(id, name) => {
                  setRenamingFolderId(id);
                  setRenameValue(name);
                }}
                onRenameChange={setRenameValue}
                onRenameSave={async (folderId) => {
                  try {
                    const next = await renameProject3dFolder(
                      project.id,
                      folderId,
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
                onDeleteFolder={async (folderId) => {
                  try {
                    const next = await deleteProject3dFolder(
                      project.id,
                      folderId,
                      workspaceId,
                    );
                    onUpdated?.(next);
                    if (selectedFolderId === folderId) {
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
                canDeleteFolder={(folders || []).length > 1}
                onNewFolderNameChange={setNewFolderName}
                onCreateFolder={onCreateFolder}
              />

              {editable ? (
                <label
                  className="site-dropzone site-dropzone--compact"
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
                    {uploading ? "Uploading…" : "Drop images here or browse"}
                  </strong>
                  <span>New uploads are private until published</span>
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

              <ImageGalleryGrid
                images={hostVisibleImages}
                editable={editable}
                overviewId={selectedOverviewId}
                folders={hostFolders}
                moveMenuImageId={moveMenuImageId}
                onMoveMenuToggle={setMoveMenuImageId}
                progress={progress}
                onOpenLightbox={(id) => openLightbox(hostVisibleImages, id)}
                onSetOverview={async (imageId) => {
                  try {
                    const next = await selectOverview3dImage(
                      project.id,
                      imageId,
                      workspaceId,
                    );
                    onUpdated?.(next);
                    setMessage("Overview image updated.");
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : "Failed to set overview",
                    );
                  }
                }}
                onTogglePublish={async (imageId, pub) => {
                  try {
                    const next = await setProject3dImagePublished(
                      project.id,
                      imageId,
                      pub,
                      workspaceId,
                    );
                    onUpdated?.(next);
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : "Publish failed",
                    );
                  }
                }}
                onMove={async (imageId, folderId) => {
                  setMoveMenuImageId(null);
                  try {
                    const next = await moveProject3dImage(
                      project.id,
                      imageId,
                      folderId,
                      workspaceId,
                    );
                    onUpdated?.(next);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Move failed");
                  }
                }}
                onRemove={async (imageId) => {
                  if (!confirm("Delete this image?")) return;
                  try {
                    const next = await removeProject3dImage(
                      project.id,
                      imageId,
                      workspaceId,
                    );
                    onUpdated?.(next);
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : "Delete failed",
                    );
                  }
                }}
                clientActionsOnly={false}
              />
              {!hostVisibleImages.length ? (
                <p className="site-3d-empty">No images in this folder yet.</p>
              ) : null}
            </>
          )}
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

      {lightbox ? (
        <Overview3DLightbox
          images={lightbox.images}
          index={lightbox.index}
          onIndexChange={(next) =>
            setLightbox((lb) => (lb ? { ...lb, index: next } : null))
          }
          onClose={() => setLightbox(null)}
          showDownload
        />
      ) : null}
    </SiteSection>
  );
}

function HostFolderTabs({
  folders,
  selectedFolderId,
  counts,
  editable,
  renamingFolderId,
  renameValue,
  newFolderName,
  onSelectFolder,
  onRenameStart,
  onRenameChange,
  onRenameSave,
  onRenameCancel,
  onDeleteFolder,
  canDeleteFolder,
  onNewFolderNameChange,
  onCreateFolder,
}: {
  folders: Project3DFolder[];
  selectedFolderId: string;
  counts: Record<string, number>;
  editable: boolean;
  renamingFolderId: string | null;
  renameValue: string;
  newFolderName: string;
  onSelectFolder: (id: string) => void;
  onRenameStart: (id: string, name: string) => void;
  onRenameChange: (v: string) => void;
  onRenameSave: (folderId: string) => void;
  onRenameCancel: () => void;
  onDeleteFolder: (folderId: string) => void;
  canDeleteFolder: boolean;
  onNewFolderNameChange: (v: string) => void;
  onCreateFolder: (e: FormEvent) => void;
}) {
  return (
    <div className="site-3d-folder-tabs-wrap">
      <div className="site-3d-folder-tabs" role="tablist">
        {folders.map((folder) => {
          const active = folder.id === selectedFolderId;
          if (renamingFolderId === folder.id) {
            return (
              <div key={folder.id} className="site-3d-folder-tab-rename">
                <SiteInput
                  value={renameValue}
                  onChange={(e) => onRenameChange(e.target.value)}
                />
                <SiteButton
                  type="button"
                  variant="accent"
                  onClick={() => onRenameSave(folder.id)}
                >
                  Save
                </SiteButton>
                <SiteButton type="button" variant="ghost" onClick={onRenameCancel}>
                  Cancel
                </SiteButton>
              </div>
            );
          }
          return (
            <div
              key={folder.id}
              className="site-3d-folder-tab"
              data-active={active}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectFolder(folder.id)}
              >
                <span>{folder.name}</span>
                <span className="site-3d-folder-count">{counts[folder.id] || 0}</span>
              </button>
              {editable && active ? (
                <span className="site-3d-folder-tab-tools">
                  <button
                    type="button"
                    title="Rename folder"
                    onClick={() => onRenameStart(folder.id, folder.name)}
                  >
                    <Pencil size={14} strokeWidth={2} />
                  </button>
                  {canDeleteFolder ? (
                    <button
                      type="button"
                      title="Delete folder"
                      onClick={() => onDeleteFolder(folder.id)}
                    >
                      <Trash2 size={14} strokeWidth={2} />
                    </button>
                  ) : null}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {editable ? (
        <form onSubmit={onCreateFolder} className="site-3d-new-folder-inline">
          <SiteInput
            placeholder="New folder"
            value={newFolderName}
            onChange={(e) => onNewFolderNameChange(e.target.value)}
          />
          <SiteButton type="submit" variant="ghost" title="Add folder">
            <FolderPlus size={16} strokeWidth={2} />
          </SiteButton>
        </form>
      ) : null}
    </div>
  );
}

function ClientFolderGallery({
  folders,
  normalized,
  overviewId,
  expanded,
  onToggleFolder,
  publishedCountInFolder,
  onOpenLightbox,
}: {
  folders: Project3DFolder[];
  normalized: ReturnType<typeof normalizeProject3dState>;
  overviewId?: string;
  expanded: Record<string, boolean>;
  onToggleFolder: (id: string) => void;
  publishedCountInFolder: (folderId: string) => number;
  onOpenLightbox: (images: Project3DImage[], imageId: string) => void;
}) {
  if (!folders.length) {
    return <p className="site-3d-empty">No published 3D images yet.</p>;
  }
  return (
    <div className="site-3d-client-folders">
      {folders.map((folder) => {
        const images = imagesInFolder(normalized.images3d || [], folder.id).filter(
          is3dImagePublished,
        );
        const count = publishedCountInFolder(folder.id);
        const isOpen = Boolean(expanded[folder.id]);
        return (
          <div key={folder.id} className="site-3d-client-folder">
            <button
              type="button"
              className="site-3d-client-folder-trigger"
              onClick={() => onToggleFolder(folder.id)}
              aria-expanded={isOpen}
            >
              {isOpen ? (
                <ChevronDown size={16} strokeWidth={2} />
              ) : (
                <ChevronRight size={16} strokeWidth={2} />
              )}
              <span className="site-3d-client-folder-name">{folder.name}</span>
              <span className="site-3d-folder-count">{count}</span>
            </button>
            {isOpen ? (
              <ImageGalleryGrid
                images={images}
                editable={false}
                overviewId={overviewId}
                folders={[]}
                moveMenuImageId={null}
                onMoveMenuToggle={() => {}}
                progress={{}}
                onOpenLightbox={(id) => onOpenLightbox(images, id)}
                onSetOverview={async () => {}}
                onTogglePublish={async () => {}}
                onMove={async () => {}}
                onRemove={async () => {}}
                clientActionsOnly
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function ImageGalleryGrid({
  images,
  editable,
  overviewId,
  folders,
  moveMenuImageId,
  onMoveMenuToggle,
  progress,
  onOpenLightbox,
  onSetOverview,
  onTogglePublish,
  onMove,
  onRemove,
  clientActionsOnly,
}: {
  images: Project3DImage[];
  editable: boolean;
  overviewId?: string;
  folders: Project3DFolder[];
  moveMenuImageId: string | null;
  onMoveMenuToggle: (id: string | null) => void;
  progress: Record<string, number>;
  onOpenLightbox: (imageId: string) => void;
  onSetOverview: (imageId: string) => Promise<void>;
  onTogglePublish: (imageId: string, publish: boolean) => Promise<void>;
  onMove: (imageId: string, folderId: string) => Promise<void>;
  onRemove: (imageId: string) => Promise<void>;
  clientActionsOnly: boolean;
}) {
  if (!images.length) return null;
  return (
    <div className="site-3d-grid site-3d-grid--gallery">
      {images.map((image) => (
        <ImageCard
          key={image.id}
          image={image}
          isOverview={image.id === overviewId}
          published={is3dImagePublished(image)}
          editable={editable}
          clientActionsOnly={clientActionsOnly}
          folders={folders}
          moveMenuOpen={moveMenuImageId === image.id}
          onMoveMenuToggle={() =>
            onMoveMenuToggle(moveMenuImageId === image.id ? null : image.id)
          }
          progress={progress[image.fileName]}
          onPreview={() => onOpenLightbox(image.id)}
          onSetOverview={() => onSetOverview(image.id)}
          onTogglePublish={(pub) => onTogglePublish(image.id, pub)}
          onMove={(folderId) => onMove(image.id, folderId)}
          onRemove={() => onRemove(image.id)}
        />
      ))}
    </div>
  );
}

function ImageCard({
  image,
  isOverview,
  published,
  editable,
  clientActionsOnly,
  folders,
  moveMenuOpen,
  onMoveMenuToggle,
  progress,
  onPreview,
  onSetOverview,
  onTogglePublish,
  onMove,
  onRemove,
}: {
  image: Project3DImage;
  isOverview: boolean;
  published: boolean;
  editable: boolean;
  clientActionsOnly: boolean;
  folders: Project3DFolder[];
  moveMenuOpen: boolean;
  onMoveMenuToggle: () => void;
  progress?: number;
  onPreview: () => void;
  onSetOverview: () => void;
  onTogglePublish: (publish: boolean) => void;
  onMove: (folderId: string) => void;
  onRemove: () => void;
}) {
  const moveRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moveMenuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (moveRef.current && !moveRef.current.contains(e.target as Node)) {
        onMoveMenuToggle();
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [moveMenuOpen, onMoveMenuToggle]);

  return (
    <div className="site-3d-card">
      <button
        type="button"
        className="site-3d-card-thumb"
        onClick={onPreview}
        aria-label={`Preview ${image.fileName}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image.downloadUrl} alt={image.fileName} />
        <div className="site-3d-card-badges">
          {!clientActionsOnly ? (
            published ? (
              <span className="site-3d-corner-badge" data-kind="published">
                Published
              </span>
            ) : (
              <span className="site-3d-corner-badge" data-kind="private">
                Private
              </span>
            )
          ) : null}
          {isOverview ? (
            <span className="site-3d-corner-badge" data-kind="overview">
              Overview
            </span>
          ) : null}
        </div>
        {progress != null ? (
          <div className="site-upload-preview-progress">
            <i style={{ width: `${progress}%` }} />
          </div>
        ) : null}
      </button>

      {editable && !clientActionsOnly ? (
        <div className="site-3d-card-toolbar">
          <button
            type="button"
            className="site-3d-icon-btn"
            data-active={isOverview}
            title="Set as overview"
            onClick={(e) => {
              e.stopPropagation();
              onSetOverview();
            }}
          >
            <Star
              size={16}
              strokeWidth={2}
              fill={isOverview ? "currentColor" : "none"}
            />
          </button>
          <button
            type="button"
            className="site-3d-icon-btn"
            data-published={published ? "true" : "false"}
            title={published ? "Unpublish" : "Publish"}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePublish(!published);
            }}
          >
            {published ? (
              <Eye size={16} strokeWidth={2} />
            ) : (
              <EyeOff size={16} strokeWidth={2} />
            )}
          </button>
          <div className="site-3d-move-wrap" ref={moveRef}>
            <button
              type="button"
              className="site-3d-icon-btn"
              title="Move to folder"
              onClick={(e) => {
                e.stopPropagation();
                onMoveMenuToggle();
              }}
            >
              <Folder size={16} strokeWidth={2} />
            </button>
            {moveMenuOpen ? (
              <div className="site-3d-move-menu" role="menu">
                {folders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="menuitem"
                    onClick={() => onMove(f.id)}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className="site-3d-icon-btn"
            title="Download"
            onClick={(e) => {
              e.stopPropagation();
              void downloadProject3dImage(image);
            }}
          >
            <Download size={16} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="site-3d-icon-btn site-3d-icon-btn--danger"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <Trash2 size={16} strokeWidth={2} />
          </button>
        </div>
      ) : clientActionsOnly ? (
        <div className="site-3d-card-toolbar site-3d-card-toolbar--client">
          <button
            type="button"
            className="site-3d-icon-btn"
            title="Download"
            onClick={(e) => {
              e.stopPropagation();
              void downloadProject3dImage(image);
            }}
          >
            <Download size={16} strokeWidth={2} />
          </button>
        </div>
      ) : null}
    </div>
  );
}