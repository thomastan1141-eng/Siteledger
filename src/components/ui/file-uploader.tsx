"use client";

import type { DragEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function FileUploader({
  className,
  accept,
  multiple,
  disabled,
  onFiles,
  children,
}: {
  className?: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: FileList | null) => void;
  children?: ReactNode;
}) {
  return (
    <label className={cn("sl-dropzone", className)}>
      {children || <span style={{ fontSize: 13, fontWeight: 600 }}>Drop files or browse</span>}
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          onFiles(e.dataTransfer.files);
        }}
        onDragOver={(e) => e.preventDefault()}
      />
    </label>
  );
}