"use client";

import { SiteButton } from "@/components/progress/primitives";
import { SimpleMediaUploader } from "@/components/media/simple-media-uploader";
import { useBackdropPointerDismiss } from "@/lib/hooks/use-backdrop-pointer-dismiss";

export function MediaLibraryUploadDialog({
  open,
  projectId,
  workspaceId,
  onClose,
  onUploaded,
}: {
  open: boolean;
  projectId: string;
  workspaceId: string;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const backdropDismiss = useBackdropPointerDismiss(onClose);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal
      aria-labelledby="media-library-upload-title"
      className="site-media-upload-dialog-backdrop"
      {...backdropDismiss}
    >
      <div className="site-media-upload-dialog">
        <div className="site-media-upload-dialog-header">
          <h2 id="media-library-upload-title" style={{ margin: 0, fontSize: 18 }}>
            Upload
          </h2>
          <SiteButton type="button" variant="ghost" onClick={onClose}>
            Close
          </SiteButton>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: "var(--site-text-secondary)" }}>
          Work date labels when the media was taken; upload time is recorded
          automatically on the server.
        </p>
        <SimpleMediaUploader
          compact
          projectId={projectId}
          workspaceId={workspaceId}
          onUploaded={() => {
            onUploaded();
            onClose();
          }}
        />
      </div>
    </div>
  );
}