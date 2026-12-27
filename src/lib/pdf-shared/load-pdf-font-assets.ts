const ASSET_BASE = "/purchases-print-pdf";

async function loadAssetBytes(filename: string): Promise<ArrayBuffer> {
  const name = filename.replace(/^\//, "").split("/").pop() || filename;
  if (typeof window === "undefined") {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    return readFileSync(
      join(process.cwd(), "public", "purchases-print-pdf", name),
    ).buffer as ArrayBuffer;
  }
  const res = await fetch(`${ASSET_BASE}/${name}`);
  if (!res.ok) throw new Error(`Asset missing: ${name}`);
  return res.arrayBuffer();
}

export type PdfFontAssets = {
  logo: Uint8Array;
  regular: Uint8Array;
  bold: Uint8Array;
  fallback: Uint8Array;
};

export async function loadPdfFontAssets(): Promise<PdfFontAssets> {
  const [logo, regular, bold, fallback, fallback700] = await Promise.all([
    loadAssetBytes("starry-homestead.png"),
    loadAssetBytes("Lato_400Regular.ttf"),
    loadAssetBytes("Lato_700Bold.ttf"),
    loadAssetBytes("NotoSansSC-400.woff"),
    loadAssetBytes("NotoSansSC-700.woff").catch(() =>
      loadAssetBytes("NotoSansSC-400.woff"),
    ),
  ]);
  void fallback700;
  return {
    logo: new Uint8Array(logo),
    regular: new Uint8Array(regular),
    bold: new Uint8Array(bold),
    fallback: new Uint8Array(fallback),
  };
}