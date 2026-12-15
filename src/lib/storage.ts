import { PRODUCT_IMAGES_BUCKET } from "@/lib/constants";

const STATIC_PRODUCT_PREFIX = "static/products/";

/** Публичный адрес фото товара (бакет публичный на чтение, запись — только владелец). */
export function productImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith(STATIC_PRODUCT_PREFIX)) {
    const relative = path.slice(STATIC_PRODUCT_PREFIX.length).split("/").map(encodeURIComponent).join("/");
    return `/products/${relative}`;
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return `${base}/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
