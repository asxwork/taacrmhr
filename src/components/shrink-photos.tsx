"use client";

import { useEffect, useRef } from "react";

/**
 * Wrap file inputs with this: big phone photos (over ~1.5 MB, or HEIC from iPhones) are made smaller in the browser
 * before they are sent — at most 2400 px on the long side, as JPEG — so uploads are quick and never hit a size limit
 * on the server. PDFs and small images are sent as they are. Works for every `input[type=file]` inside.
 */
export function ShrinkPhotos({ children, maxSide = 2400, maxBytes = 1_500_000 }: { children: React.ReactNode; maxSide?: number; maxBytes?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const busy = new WeakSet<HTMLInputElement>();
    const onChange = async (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (input.type !== "file" || !input.files?.length || busy.has(input)) return;
      const files = [...input.files];
      if (!files.some((f) => f.type.startsWith("image/") && (f.size > maxBytes || /hei[cf]/i.test(f.type)))) return;
      busy.add(input);
      const out = await Promise.all(files.map((f) => (f.type.startsWith("image/") && (f.size > maxBytes || /hei[cf]/i.test(f.type)) ? shrink(f, maxSide).catch(() => f) : f)));
      const dt = new DataTransfer();
      out.forEach((f) => dt.items.add(f));
      input.files = dt.files;
      busy.delete(input);
    };
    el.addEventListener("change", onChange, true);
    return () => el.removeEventListener("change", onChange, true);
  }, [maxBytes, maxSide]);
  return <div ref={box} className="contents">{children}</div>;
}

export async function shrink(file: File, maxSide: number): Promise<File> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
  if (!blob || blob.size >= file.size) return file;
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
}
