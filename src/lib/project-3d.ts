import type { Project, Project3DFolder, Project3DImage } from "./types";

export const DEFAULT_3D_FOLDER_ID = "folder-version-1";
export const DEFAULT_3D_FOLDER_NAME = "Version 1";

export function is3dImagePublished(image: Project3DImage): boolean {
  return image.published !== false;
}

export function new3dFolderId(): string {
  return `folder-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Ensure folder list + image folder assignments for reads (no Firestore write). */
export function normalizeProject3dState<
  T extends Pick<Project, "images3d" | "folders3d">,
>(project: T): T {
  const images = [...(project.images3d || [])];
  let folders = [...(project.folders3d || [])];

  const needsDefaultFolder =
    !folders.length ||
    images.some((img) => !img.folderId) ||
    images.length > 0;

  if (needsDefaultFolder && !folders.some((f) => f.id === DEFAULT_3D_FOLDER_ID)) {
    folders = [
      {
        id: DEFAULT_3D_FOLDER_ID,
        name: DEFAULT_3D_FOLDER_NAME,
        createdAt: folders[0]?.createdAt || new Date(0).toISOString(),
      },
      ...folders.filter((f) => f.id !== DEFAULT_3D_FOLDER_ID),
    ];
  }

  if (!folders.length) {
    folders = [
      {
        id: DEFAULT_3D_FOLDER_ID,
        name: DEFAULT_3D_FOLDER_NAME,
        createdAt: new Date().toISOString(),
      },
    ];
  }

  const normalizedImages = images.map((img) => ({
    ...img,
    folderId: img.folderId || DEFAULT_3D_FOLDER_ID,
    published: img.published === undefined ? true : img.published,
  }));

  return {
    ...project,
    folders3d: folders,
    images3d: normalizedImages,
  };
}

export function folderImageCounts(
  folders: Project3DFolder[],
  images: Project3DImage[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const folder of folders) counts[folder.id] = 0;
  for (const img of images) {
    const fid = img.folderId || DEFAULT_3D_FOLDER_ID;
    counts[fid] = (counts[fid] || 0) + 1;
  }
  return counts;
}

export function imagesInFolder(
  images: Project3DImage[],
  folderId: string,
): Project3DImage[] {
  return images.filter(
    (img) => (img.folderId || DEFAULT_3D_FOLDER_ID) === folderId,
  );
}

export function publishedImages(images: Project3DImage[]): Project3DImage[] {
  return images.filter(is3dImagePublished);
}

/** Client-safe project slice — strips private 3D metadata from in-memory project. */
export function projectForClientPortal(project: Project): Project {
  const normalized = normalizeProject3dState(project);
  const pub = publishedImages(normalized.images3d || []);
  const pubIds = new Set(pub.map((i) => i.id));
  const folders = (normalized.folders3d || []).filter((folder) =>
    pub.some((img) => img.folderId === folder.id),
  );
  let overview3dImageId = normalized.overview3dImageId;
  if (overview3dImageId && !pubIds.has(overview3dImageId)) {
    overview3dImageId = undefined;
  }
  const coverFromPrivate =
    normalized.coverPhotoUrl &&
    (normalized.images3d || []).some(
      (img) =>
        img.downloadUrl === normalized.coverPhotoUrl && !is3dImagePublished(img),
    );
  return {
    ...normalized,
    folders3d: folders,
    images3d: pub,
    overview3dImageId,
    coverPhotoUrl: coverFromPrivate ? null : normalized.coverPhotoUrl,
  };
}

export type OverviewImageAudience = "staff" | "client";

export function getOverviewDisplayImage(
  project: Project,
  audience: OverviewImageAudience = "staff",
): string | null | undefined {
  const normalized = normalizeProject3dState(project);
  const images = normalized.images3d || [];
  if (!images.length) return project.coverPhotoUrl;

  const pool =
    audience === "client" ? images.filter(is3dImagePublished) : images;

  if (!pool.length) {
    if (audience === "client") {
      const cover = project.coverPhotoUrl;
      if (
        cover &&
        images.some(
          (img) => img.downloadUrl === cover && !is3dImagePublished(img),
        )
      ) {
        return null;
      }
      return cover;
    }
    return project.coverPhotoUrl;
  }

  const selected =
    pool.find((img) => img.id === project.overview3dImageId) || pool[0];
  return selected.downloadUrl;
}