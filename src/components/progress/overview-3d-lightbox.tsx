"use client";

import { useCallback, useEffect } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useBackdropPointerDismiss } from "@/lib/hooks/use-backdrop-pointer-dismiss";
import type { Project3DImage } from "@/lib/types";

export async function downloadProject3dImage(image: Project3DImage) {
  const res = await fetch(image.downloadUrl);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = image.fileName || "3d-image.jpg";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function Overview3DLightbox({
  images,
  index,
  onIndexChange,
  onClose,
  showDownload = true,
}: {
  images: Project3DImage[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
  showDownload?: boolean;
}) {
  const image = images[index];
  const total = images.length;

  const goPrev = useCallback(() => {
    if (total <= 1) return;
    onIndexChange((index - 1 + total) % total);
  }, [index, total, onIndexChange]);

  const goNext = useCallback(() => {
    if (total <= 1) return;
    onIndexChange((index + 1) % total);
  }, [index, total, onIndexChange]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, goPrev, goNext]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const backdropDismiss = useBackdropPointerDismiss(onClose);

  if (!image) return null;

  return (
    <div
      className="site-3d-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      {...backdropDismiss}
    >
      <div
        className="site-3d-lightbox-inner"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="site-3d-lightbox-top">
          <div />
          <div className="site-3d-lightbox-actions">
            {showDownload ? (
              <button
                type="button"
                className="site-3d-lightbox-icon"
                title="Download"
                onClick={() => void downloadProject3dImage(image)}
              >
                <Download size={16} strokeWidth={2} />
              </button>
            ) : null}
            <button
              type="button"
              className="site-3d-lightbox-icon"
              title="Close"
              onClick={onClose}
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="site-3d-lightbox-stage">
          {total > 1 ? (
            <button
              type="button"
              className="site-3d-lightbox-nav"
              title="Previous"
              onClick={goPrev}
            >
              <ChevronLeft size={20} strokeWidth={2} />
            </button>
          ) : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.downloadUrl} alt={image.fileName} />
          {total > 1 ? (
            <button
              type="button"
              className="site-3d-lightbox-nav"
              title="Next"
              onClick={goNext}
            >
              <ChevronRight size={20} strokeWidth={2} />
            </button>
          ) : null}
        </div>

        <p className="site-3d-lightbox-counter">
          {index + 1} / {total}
        </p>
      </div>
    </div>
  );
}