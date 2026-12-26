"use client";

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="sl-empty">
      <strong>{title}</strong>
      {description ? <p style={{ margin: 0 }}>{description}</p> : null}
    </div>
  );
}